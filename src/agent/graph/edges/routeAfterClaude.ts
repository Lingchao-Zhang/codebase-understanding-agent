import { agentGraphStateType } from "../../../utils/utilTypes";

export const routeAfterClaude = (state: agentGraphStateType) => {
    // reach max interation -> terminate
    if(state.iterationCount >= state.maxIterations){
        return "saveState"
    }

    switch(state.lastStopReason){
        case "tool_use":
            return "executeToolsNode"

        case "end_turn":
            return "saveState";

        case "max_tokens":
            return "saveState";

        default:
            return "saveState";
    }
}