import Anthropic from "@anthropic-ai/sdk"
import "dotenv/config"
import { tools } from "./tools"
import { executeTools } from "../utils/toolExecutor"
import { MessageParam, ContentBlockParam } from "@anthropic-ai/sdk/resources/messages"
import { SYSTEM_PROMPT } from "./systemPrompt"
import path from "node:path"
import fs from "node:fs/promises"
import { InvestigationStateType, updateInfoType } from "../utils/utilTypes"
import { updateInvestigationState } from "../functions/functions"
import { createInspectedQueryKey, fileExists, generateProjectId, calculateTimeDifferenceInDays, generateFileContentHash } from "../utils/utilsFunctions"
import { initialiseInvestigationState, loadInvestigationState, saveInvestigationState, } from "../functions/investigationStateStorage"
import { filesChangeDetection, staleFindingsCleanUp, updateFindingsStatus } from "../functions/filesChangeDetectionService"

const FINDING_RETENTION_DAYS = 30
const claudeAPIKey = process.env.ANTHROPIC_API_KEY || ""
const client = new Anthropic(
    {
        apiKey: claudeAPIKey
    }
)


const userQuestions:string[] = [
    `
    Explain how 'fetchEventDetailById' works in event.action.ts.
    Please reuse the existing investigation state and plan.
    `
]
// retrieve project root path from command line.
const projectRootArgv = process.argv[2]

if(!projectRootArgv){
    throw new Error("Please provide a project root path!")
}

const projectRoot = path.resolve(projectRootArgv)
console.log(`Project Root: ${projectRoot}`)

const projectId = await generateProjectId(projectRoot)
const storageRoot = path.resolve("./src/storage/", "investigations", projectId)
const investigationStatePath = path.join(storageRoot, "investigation-state.json")

// check whether the current project has stored previous investigation state or not
let fileIsExist = await fileExists(investigationStatePath)
let investigationState: InvestigationStateType = fileIsExist ? await loadInvestigationState(investigationStatePath): initialiseInvestigationState()

const prepareInvestigationState = async (
    projectRoot: string,
    investigationState: InvestigationStateType
): Promise<InvestigationStateType> => {
    
    // 1. Clean up expired findings
    const currentTime = new Date().getTime()
    const updatedFindings = staleFindingsCleanUp(currentTime, investigationState.findings, FINDING_RETENTION_DAYS)
    investigationState.findings = updatedFindings

    // 2. Clean up expired summary
    if(
        investigationState.investigationSummary.invalidatedDate 
        && 
        calculateTimeDifferenceInDays(investigationState.investigationSummary.invalidatedDate, currentTime) > FINDING_RETENTION_DAYS
    ){
        investigationState.investigationSummary = { objective: "", executionFlow: [], openQuestions: [], assumptions: [], status: "valid" }
    }

    // 3. Detect changed and deleted files
    const { changedFiles, deletedFiles, validationErrors, updatedInspectedFiles } = await filesChangeDetection(projectRoot, investigationState.inspectedFiles)
    const invalidatedFiles = [...changedFiles, ...deletedFiles]
    console.log("changedFiles:", changedFiles)
    console.log("deletedFiles:", deletedFiles)
    console.log("validationErrors:", validationErrors)

    // case1: mark unverified files to valid; only mark summary as valid if it is unverified
    if(validationErrors.length === 0 && invalidatedFiles.length === 0){
        const updatedFindingsInfo: updateInfoType = {
            type: "findingsStatusUpdate",
            updateFindings: updateFindingsStatus(investigationState.findings, invalidatedFiles, validationErrors)
        }

        updateInvestigationState(investigationState, updatedFindingsInfo)

        if(investigationState.investigationSummary.status === "unverified"){
            const updateSummaryStatus: updateInfoType = {
                type: "summaryStatusUpdate",
                summary: {...investigationState.investigationSummary, status: "valid" }
            }
            updateInvestigationState(investigationState, updateSummaryStatus) 
        }
    } 
    
    // case2: mark unverified files in invalidatedFiles as stale, otherwise, mark them as valid; mark summary as stale
    else if(validationErrors.length === 0 && invalidatedFiles.length > 0){
        const updatedInspectedFilesInfo: updateInfoType = {
            type: "inspectedFilesUpdate",
            inspectedFiles: updatedInspectedFiles
        }

        const updatedFindingsInfo: updateInfoType = {
            type: "findingsStatusUpdate",
            updateFindings: updateFindingsStatus(investigationState.findings, invalidatedFiles, validationErrors)
        }

        updateInvestigationState(investigationState, updatedInspectedFilesInfo)
        updateInvestigationState(investigationState, updatedFindingsInfo)

        if(investigationState.investigationSummary.status !== "stale"){
            const updateSummaryStatus: updateInfoType = {
                type: "summaryStatusUpdate",
                summary: {...investigationState.investigationSummary, status: "stale" }
            }
            updateInvestigationState(investigationState, updateSummaryStatus) 
        }
    } 

    // case3: mark files in validationErrors as unverified; only mark summary as unverified if it is valid
    else if(validationErrors.length > 0 && invalidatedFiles.length === 0){
        const updatedFindingsInfo: updateInfoType = {
            type: "findingsStatusUpdate",
            updateFindings: updateFindingsStatus(investigationState.findings, invalidatedFiles, validationErrors)
        }
        updateInvestigationState(investigationState, updatedFindingsInfo)

        if(investigationState.investigationSummary.status === "valid"){

            const updateSummaryStatus: updateInfoType = {
                type: "summaryStatusUpdate",
                summary: {...investigationState.investigationSummary, status: "unverified" }
            }
            updateInvestigationState(investigationState, updateSummaryStatus)    
        }
    } 
    
    // case4: mark files in validationErrors as unverified and mark files in invalidatedFiles as stale
    else if(invalidatedFiles.length > 0 && validationErrors.length > 0){
        const updatedInspectedFilesInfo: updateInfoType = {
            type: "inspectedFilesUpdate",
            inspectedFiles: updatedInspectedFiles
        }
        
        const updatedFindingsInfo: updateInfoType = {
            type: "findingsStatusUpdate",
            updateFindings: updateFindingsStatus(investigationState.findings, invalidatedFiles, validationErrors)
        }
        
        updateInvestigationState(investigationState, updatedInspectedFilesInfo)
        updateInvestigationState(investigationState, updatedFindingsInfo)
        if(investigationState.investigationSummary.status !== "stale"){
            const updateSummaryStatus: updateInfoType = {
                type: "summaryStatusUpdate",
                summary: {...investigationState.investigationSummary, status: "stale" }
            }
            updateInvestigationState(investigationState, updateSummaryStatus) 
        }
    } 
    return investigationState;
};

const runAgent = async (
    projectRoot: string,
    investigationState: InvestigationStateType,
    claudeMessages: MessageParam[]
) => {
    // fileToolsCreator only needs to be initialised once
    const executeTool = executeTools(projectRoot, investigationState)
    const serializableInvestigationState = {
        inspectedFiles: Object.fromEntries(investigationState.inspectedFiles), 
        inspectedQueries: Array.from(investigationState.inspectedQueries),
        findings: investigationState.findings,
        investigationSummary: investigationState.investigationSummary
    } 
    const systemPromptWithInvestigationState = `
        ${SYSTEM_PROMPT}
        # Current Investigation State

        The following information was retrieved from the persistent
        investigation state of the current project.

        ${JSON.stringify(serializableInvestigationState, null, 2)}

        You MUST review and reuse this information before making
        any file-related tool calls.
    `

    /* agent loop
    Claude wants a tool -> Find the tool_use block -> Execute it 
    -> Add Claude's response + tool result to messages -> Loop again
    */
    while(true){
        const response = await client.messages.create(
            {
                model: "claude-haiku-4-5",
                max_tokens: 1024,
                system: systemPromptWithInvestigationState,
                tools,
                messages: claudeMessages
            }
        )
        
        // if the reason that Claude stops is not requesting for tools, then exit the loop
        if(response.stop_reason !== "tool_use"){
            const answer = response.content.find(block => block.type="text")
            console.log(answer)
            break
        }
    
        // 1. save the Claude's request for tools use(ensure it knows the request in the next iteration)
        claudeMessages.push(
            {
                role:"assistant",
                content: response.content
            }
        )
    
        // 2. retrieve all tools that Claude reqeusts
        const toolUses = response.content.filter(block => block.type === "tool_use")
    
        // 3. map all tools reqeusted to the corresponding function, execute them and get results
        const toolsResults: ContentBlockParam[] = []
    
        for (const toolUse of toolUses){
            const toolInput: any = toolUse.input
            // executeTool will be executed one or more time when agent is calling a tool
            const toolResult = await executeTool(toolUse.name, toolUse.input)
            if(toolResult && toolUse.name === "read_file" && "relativePath" in toolResult){
                const relativePath = toolResult.relativePath
                const absolutePath = `${projectRoot}/${relativePath}`
                const fileStat = await fs.stat(absolutePath)
                const fileContentHash = await generateFileContentHash(absolutePath)
                const currentInvestigatedRanges = investigationState.inspectedFiles.get(relativePath) ? 
                investigationState.inspectedFiles.get(relativePath)?.inspectedRanges : 
                []
                const inspectedFileUpdate: updateInfoType = {              
                        type: "inspectedFile",
                        filePath: relativePath,
                        inspectedInfo: {
                            inspectedRanges: [
                                ...(currentInvestigatedRanges ?? []),
                                {
                                    startLine: toolResult.startLine ?? 1,
                                    endLine: toolResult.endLine ?? toolResult.totalLines
                                }
                            ],
                            fullFileRead: (toolResult.startLine === undefined && toolResult.endLine === undefined)
                            ||
                            (toolResult.startLine === 1 && toolResult.endLine === toolResult.totalLines),
                            fileFingerPrint: { mtimeMs: fileStat.mtimeMs, size: fileStat.size, fileContentHash}
                        }               
                } 
                updateInvestigationState(investigationState, inspectedFileUpdate)
            }
            
            if(toolUse.name === "search_files"){
                const updateInspectedQuery: updateInfoType = {
                    type: "inspectedQuery", 
                    inspectedQuery: createInspectedQueryKey(toolInput.query, toolInput?.relativePath)
                }
                updateInvestigationState(investigationState, updateInspectedQuery)
            }
            toolsResults.push(
                {
                    type: "tool_result",
                    tool_use_id: toolUse.id,
                    content: JSON.stringify(toolResult)
                }
            )
        }
    
        // 4. send the result back to Claude
        claudeMessages.push(
            {
                role: "user",
                content: toolsResults
            }
        )
    }
}

for(const userQuestion of userQuestions){
    console.log("current question:", userQuestion)
    const claudeMessages: MessageParam[] = [{ content: userQuestion, role: 'user' }]

    // check whether changes detection is needed or not
    fileIsExist = await fileExists(investigationStatePath) 

    const preparedInvestigationState = fileIsExist ? await prepareInvestigationState(projectRoot, investigationState) : investigationState
    await runAgent(projectRoot, preparedInvestigationState, claudeMessages)
}

await saveInvestigationState(investigationState, investigationStatePath)
