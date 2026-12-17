import { MessageParam } from "@anthropic-ai/sdk/resources/messages"

export type LineRange = {
  startLine: number;
  endLine: number;
}

export type inspectedFilesType = {
    inspectedRanges: LineRange[];
    fullFileRead: boolean;
    fileFingerPrint: fileFingerPrintType;
}

export type findingStatus = "valid" | "stale" | "unverified"

export type findingType = {
    description: string;
    relativePath: string; 
    startLine: number;
    endLine: number;
    status: findingStatus;
    invalidatedDate?: number;
}

export type investigationSummaryType = {
    // summary statement
    objective: string;
    
    // investigated execution flow so far
    executionFlow: string[];

    // unresolved questions still need to be investigated
    openQuestions: string[];

    assumptions: string[];

    status: findingStatus;

    invalidatedDate?: number;
}

type investigationTaskStatus = "pending" | "in_progess" | "completed" | "blocked"
export type investigationPlanStatus = "in_progress" | "completed"

export type investigationTaskType = {
    id: string;
    description: string;
    expectedEvidence: string;
    status: investigationTaskStatus;
}

export type investigationPlanType = {
    objective: string;
    tasks: investigationTaskType[];
    status: investigationPlanStatus;
}

export type fileFingerPrintType = {
    mtimeMs: number;
    size: number;
    fileContentHash: string;
}
/*
define an type investigationStateType to record the details of inspected files & search queries,
findings and intermediate summary
*/

export type InvestigationStateType = {

    // key is relative file path
    inspectedFiles: Map<string, inspectedFilesType>

    // each element is "query::relativePath" string format e.g.: "authentication::auth.ts"
    inspectedQueries: Set<string>

    // findings found from the inspected files [file1Finding]
    findings: findingType[]
    
    investigationSummary: investigationSummaryType;

    // trivial or moderate questions don't need a investigation plan
    investigationPlan: investigationPlanType | null
}

export type updateInfoType = {
    type: "finding",
    description: string, 
    relativePath: string, 
    startLine: number, 
    endLine: number,
    status: findingStatus
} | {
    type: "inspectedFile",
    filePath: string,
    inspectedInfo: inspectedFilesType
} | {
    type: "inspectedQuery",
    inspectedQuery: string
} | {
    type: "summary",
    summary: investigationSummaryType
} | {
    type: "plan",
    plan: investigationPlanType
} | {
    type: "inspectedFilesUpdate",
    inspectedFiles: Map<string, inspectedFilesType>
} | {
    type: "findingsStatusUpdate",
    updateFindings: findingType[]
} | {
    type: "summaryStatusUpdate",
    summary: investigationSummaryType
}

export type ToolError = {
    success: boolean;
    error: string;
    message: string;
    suggestion: string;
}

export type executionStatusType = "running"
  | "completed"
  | "max_iterations"
  | "incomplete";

export type agentGraphStateType = {
    // project info
    projectRoot: string;

    // user input
    userQuestion: string;

    // state info
    hasPreviousState: boolean;
    investigationState: InvestigationStateType;
    claudeMessages: MessageParam[];
    stateStoredPath: string;

    // execution info
    iterationCount: number;
    maxIterations: number;
    lastStopReason: string | null;
    executionStatus: executionStatusType;

    // answer
    finalAnswer: string | null
}