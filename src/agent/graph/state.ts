
import { StateSchema } from "@langchain/langgraph";
import { z } from "zod";
import { InvestigationStateType } from "../../utils/utilTypes";
import { MessageParam } from "@anthropic-ai/sdk/resources/messages"

export const AgentGraphState = new StateSchema({
  // Project info
  projectRoot: z.string(),

  // User input
  userQuestion: z.string(),

  // State info
  hasPreviousState: z.boolean(),
  investigationState: z.custom<InvestigationStateType>(),
  claudeMessages: z.custom<MessageParam[]>(),
  stateStoredPath: z.string(),

  // Execution info
  iterationCount: z.number(),
  maxIterations: z.number(),
  lastStopReason: z.string().nullable(),
  executionStatus: z.enum([
    "running",
    "completed",
    "max_iterations",
    "incomplete"
  ]),

  // Answer
  finalAnswer: z.string().nullable(),
});

export const FINDING_RETENTION_DAYS = 30
