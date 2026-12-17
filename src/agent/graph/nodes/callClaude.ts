import Anthropic from "@anthropic-ai/sdk";
import { MessageParam } from "@anthropic-ai/sdk/resources/messages"
import { SYSTEM_PROMPT } from "../../systemPrompt";
import { agentGraphStateType, executionStatusType } from "../../../utils/utilTypes";
import { tools } from "../../tools";

export const createCallClaude = (client: Anthropic) => {

  return async (
    state: agentGraphStateType
  ) => {
      const investigatinState = state.investigationState
      const serializableInvestigationState = {
          inspectedFiles: Object.fromEntries(investigatinState.inspectedFiles), 
          inspectedQueries: Array.from(investigatinState.inspectedQueries),
          findings: investigatinState.findings,
          investigationSummary: investigatinState.investigationSummary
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
    
      // 1. Call Claude
      const response = await client.messages.create(
        {
            model: "claude-haiku-4-5",
            max_tokens: 1024,
            system: systemPromptWithInvestigationState,
            tools,
            messages: state.claudeMessages
        }
    )

      // 2. Append Claude's response to the conversation
      const updatedMessages: MessageParam[] = [
        ...state.claudeMessages,
        {
          role: "assistant",
          content: response.content,
        },
      ];

      // 3. Extract the final answer, if Claude has finished
      const finalAnswer =
        response.stop_reason === "end_turn"
          ? response.content
              .filter((block) => block.type === "text")
              .map((block) => block.text)
              .join("\n")
          : null;

      // 4. Determine execution status
      const nextIteration = state.iterationCount + 1;

      let executionStatus: executionStatusType = "running";

      if (response.stop_reason === "end_turn") {
        executionStatus = "completed";
      } else if (response.stop_reason === "max_tokens") {
        executionStatus = "incomplete";
      } else if (
        response.stop_reason === "tool_use" &&
        nextIteration >= state.maxIterations
      ) {
        executionStatus = "max_iterations";
      }

      // 5. Return updated graph state
      return {
        claudeMessages: updatedMessages,
        lastStopReason: response.stop_reason,
        iterationCount: nextIteration,
        executionStatus,
        finalAnswer,
      };
    }
}
