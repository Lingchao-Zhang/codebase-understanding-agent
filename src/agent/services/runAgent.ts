import { MessageParam } from "@anthropic-ai/sdk/resources/messages"
import { buildGraph } from "../graph/buildGraph"
import { initialiseInvestigationState } from "../../functions/investigationStateStorage"

export const runAgent = async (
    projectRoot: string,
    userQuestion: string,
    claudeMessages: MessageParam[],
    stateStoredPath: string,
    hasPreviousState: boolean,
    maxIterations: number
) => {
    const agentGraph = buildGraph(projectRoot)
    const agentGraphState = await agentGraph.invoke(
        {
            projectRoot,
            userQuestion,
            hasPreviousState,
            investigationState: initialiseInvestigationState(),
            claudeMessages,
            stateStoredPath,
            iterationCount: 0,
            maxIterations,
            lastStopReason: null,
            executionStatus: "running",
            finalAnswer: null
        },
        {
            recursionLimit: Math.max(25, maxIterations * 2 + 10)
        }
    )
    
    return agentGraphState.finalAnswer

}