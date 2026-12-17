import { END, START, StateGraph } from "@langchain/langgraph"
import { executeTools } from "../../utils/toolExecutor"
import { createExecuteTools } from "./nodes/executeTools"
import { initialiseState } from "./nodes/initialiseState"
import { AgentGraphState } from "./state"
import { loadPreviousState } from "./nodes/loadPreviousState"
import { prepareState } from "./nodes/prepareState"
import { saveState } from "./nodes/saveState"
import { createCallClaude } from "./nodes/callClaude"
import { routeInitialState } from "./edges/routeInitialState"
import { routeAfterClaude } from "./edges/routeAfterClaude"
import { createClaudeClient } from "../services/claudeClient"

export const buildGraph = (projectRoot: string) => {
    const client = createClaudeClient()

    const callClaude = createCallClaude(client)

    // toolsFactory only needs to be initialised once
    const toolsFactory = executeTools(projectRoot)

    // initialise tools factory, how to pass it to executeToolsNode
    const executeToolsNode = createExecuteTools(toolsFactory)

    const graph = new StateGraph(AgentGraphState)
                  // register all six nodes
                  .addNode("initialiseState", initialiseState)
                  .addNode("loadPreviousState", loadPreviousState)
                  .addNode("prepareState", prepareState)
                  .addNode("saveState", saveState)
                  .addNode("callClaude", callClaude)
                  .addNode("executeToolsNode", executeToolsNode)

                  // register conditional edges
                  .addConditionalEdges(
                        START, 
                        routeInitialState, 
                        {
                            loadPreviousState: "loadPreviousState",
                            initialiseState: "initialiseState"
                        }
                    )
                  .addConditionalEdges(
                        "callClaude",
                        routeAfterClaude,
                        {
                            executeToolsNode: "executeToolsNode",
                            saveState: "saveState",
                        }
                    )

                  // register edges
                  .addEdge("initialiseState", "callClaude")
                  .addEdge("loadPreviousState", "prepareState")
                  .addEdge("prepareState", "callClaude")

                  // loop back
                  .addEdge("executeToolsNode", "callClaude")
                  .addEdge("saveState", END)

    return graph.compile()
}