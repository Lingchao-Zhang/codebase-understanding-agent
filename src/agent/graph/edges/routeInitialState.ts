import { agentGraphStateType } from "../../../utils/utilTypes";

export const routeInitialState = (state: agentGraphStateType) => {
    if(state.hasPreviousState){
        return "loadPreviousState"
    } else {
        return "initialiseState"
    }
} 