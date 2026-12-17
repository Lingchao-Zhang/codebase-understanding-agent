import { updateInvestigationState } from "../../../functions/functions";
import { executeTools } from "../../../utils/toolExecutor";
import { createInspectedQueryKey, generateFileContentHash } from "../../../utils/utilsFunctions";
import { agentGraphStateType, updateInfoType } from "../../../utils/utilTypes";
import { ContentBlockParam, MessageParam } from "@anthropic-ai/sdk/resources/messages"
import fs from "node:fs/promises"

export const createExecuteTools = (
    executeTool: ReturnType<typeof executeTools>
) => {

    // return a node function: executeToolsNode
    return async (state: agentGraphStateType) => {
        let updatedInvestigationState = {
            ...state.investigationState
        };
     
        let updatedClaudeMessages: MessageParam[] = [ ...state.claudeMessages ]
        const lastAssistantMessage = [...state.claudeMessages]
            .reverse()
            .find(message => message.role === "assistant");

        // 2. retrieve all tools that Claude reqeusts
        const toolUses = typeof lastAssistantMessage?.content !== "string" ? 
            lastAssistantMessage?.content.filter(
                block => block.type === "tool_use"
            )
            :
            []
        
        if(toolUses && toolUses.length > 0){
            // 3. map all tools reqeusted to the corresponding function, execute them and get results
            const toolsResults: ContentBlockParam[] = []
            for (const toolUse of toolUses){
                const toolInput: any = toolUse.input
                // executeTool will be executed one or more time when agent is calling a tool
                const toolResult = await executeTool(updatedInvestigationState, toolUse.name, toolUse.input)
                if(toolResult && toolUse.name === "read_file" && "relativePath" in toolResult){
                    const relativePath = toolResult.relativePath
                    const absolutePath = `${state.projectRoot}/${relativePath}`
                    const fileStat = await fs.stat(absolutePath)
                    const fileContentHash = await generateFileContentHash(absolutePath)
                    const currentInvestigatedRanges = updatedInvestigationState.inspectedFiles.get(relativePath) ? 
                    updatedInvestigationState.inspectedFiles.get(relativePath)?.inspectedRanges : 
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
                    updateInvestigationState(updatedInvestigationState, inspectedFileUpdate)
                }
                
                if(toolUse.name === "search_files"){
                    const updateInspectedQuery: updateInfoType = {
                        type: "inspectedQuery", 
                        inspectedQuery: createInspectedQueryKey(toolInput.query, toolInput?.relativePath)
                    }
                    updateInvestigationState(updatedInvestigationState, updateInspectedQuery)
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
            updatedClaudeMessages.push(
                {
                    role: "user",
                    content: toolsResults
                }
            )
        }
        return {
            investigationState: updatedInvestigationState,
            claudeMessages: updatedClaudeMessages
        }
    };
};