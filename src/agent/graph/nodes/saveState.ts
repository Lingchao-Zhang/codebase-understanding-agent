import { saveInvestigationState } from "../../../functions/investigationStateStorage";
import { agentGraphStateType } from "../../../utils/utilTypes";

export const saveState = async (state: agentGraphStateType) => {
    await saveInvestigationState(state.investigationState, state.stateStoredPath) 
}