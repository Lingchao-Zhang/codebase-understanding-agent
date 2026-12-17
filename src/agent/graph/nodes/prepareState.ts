import { prepareInvestigationState } from "../../../functions/filesChangeDetectionService";
import { agentGraphStateType } from "../../../utils/utilTypes";
import { FINDING_RETENTION_DAYS } from "../state";

export const prepareState = async (state: agentGraphStateType) => {
    console.log("[Executed Node]: prepareState")
    const updatedState = await prepareInvestigationState(
            state.projectRoot,
            state.investigationState,
            FINDING_RETENTION_DAYS
        )
    return {
        investigationState: updatedState
    }
}