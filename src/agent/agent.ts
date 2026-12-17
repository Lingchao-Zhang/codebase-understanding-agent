import { MessageParam } from "@anthropic-ai/sdk/resources/messages"
import path from "node:path"
import { fileExists, generateProjectId } from "../utils/utilsFunctions"
import { runAgent } from "./services/runAgent"

const MAX_ITERATION = 15

const userQuestions:string[] = [
    `
    Explain permission-probe.ts. What does getPermissionStatus return, and what is the value of permissionLevel?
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


for(const userQuestion of userQuestions){
    console.log("current question:", userQuestion)
    const claudeMessages: MessageParam[] = [{ content: userQuestion, role: 'user' }]

    // check whether the current project has stored previous investigation state or not
    const fileIsExist = await fileExists(investigationStatePath) 

    const finalAnswer = await runAgent(
        projectRoot, 
        userQuestion,
        claudeMessages,
        investigationStatePath,
        fileIsExist,
        MAX_ITERATION
    )
    console.log("Final Answer:", finalAnswer)
}

