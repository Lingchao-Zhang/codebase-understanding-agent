import { loadInvestigationState } from "../../../functions/investigationStateStorage"
import { agentGraphStateType } from "../../../utils/utilTypes"

export const loadPreviousState = async (state: agentGraphStateType) => {
    return {
        investigationState: await loadInvestigationState(state.stateStoredPath)
    }
}