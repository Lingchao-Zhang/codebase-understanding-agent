import { findingType, inspectedFilesType, InvestigationStateType, updateInfoType } from "../utils/utilTypes"
import fs from "node:fs/promises"
import { calculateTimeDifferenceInDays, generateFileContentHash } from "../utils/utilsFunctions";
import { updateInvestigationState } from "./functions";

// detect changed files in all inspectedFiles and return a list of relative path of changed files
export const filesChangeDetection = async (projectRoot: string, inspectedFiles: Map<string, inspectedFilesType>) => {
    const changedFiles:string[] = []

    // Handle deleted files 
    const deletedFiles: string[] = [];

    // handle validation error files (inaccessible/permission limited)
    const validationErrors: string[] = [];

    const updatedInspectedFiles = new Map<string, {inspectedRanges: Array<{startLine: number, endLine: number}>, fullFileRead: boolean, fileFingerPrint: { mtimeMs: number, size: number, fileContentHash: string }}>()
    for(const [relativePath, inspectedFile] of inspectedFiles){
        const { mtimeMs, size, fileContentHash} = inspectedFile.fileFingerPrint
        try {
            const absolutePath = `${projectRoot}/${relativePath}`
            const latestFileStat = await fs.stat(absolutePath)

            // fast-path assumption
            // FUTURE IMPROVEMENT: A reliable and robust file change detection mechanism
            if(latestFileStat.mtimeMs !== mtimeMs || latestFileStat.size !== size){
                // if fast-path assumption doesn't pass, use file content hash to verify strictly.
                const latestFileContentHash = await generateFileContentHash(absolutePath)

                // strict verification doesn't pass, the file did changed
                if(latestFileContentHash !== fileContentHash){
                    changedFiles.push(relativePath)
                } else {
                    updatedInspectedFiles.set(relativePath, {
                        ...inspectedFile,
                        fileFingerPrint: {
                            mtimeMs: latestFileStat.mtimeMs,
                            size: latestFileStat.size,
                            fileContentHash
                        }
                    })
                }
            } else {
                updatedInspectedFiles.set(relativePath, {
                        ...inspectedFile,
                        fileFingerPrint: {
                            mtimeMs: latestFileStat.mtimeMs,
                            size: latestFileStat.size,
                            fileContentHash
                        }
                })
            }
        } catch (error) {
            if (
                error instanceof Error &&
                "code" in error &&
                error.code === "ENOENT"
            ) {
                deletedFiles.push(relativePath);
            } else {
                validationErrors.push(relativePath)

                // keep original finger print to detect change after resolving validation errors
                updatedInspectedFiles.set(relativePath, inspectedFile)
            }
        }
    }

    return {
        changedFiles,
        deletedFiles,
        validationErrors,
        updatedInspectedFiles
    }
}

export const updateFindingsStatus = (
    findings: findingType[],
    invalidatedFiles: string[],
    validationErrors: string[]
): findingType[] => {
    // use Set to improve efficiency
    const invalidatedFilesSet = new Set(invalidatedFiles);
    const validationErrorsSet = new Set(validationErrors)
    const invalidatedDate = new Date().getTime()
    
    // case1: mark unverified files to valid
    if(validationErrorsSet.size === 0 && invalidatedFilesSet.size === 0){
        return findings.map((finding) => {
            if(finding.status === "unverified"){
                return {
                    ...finding,
                    status: "valid"
                }
            } 
            return {...finding}
        })
    } 
    
    // case2: mark unverified files in invalidatedFiles as stale, otherwise, mark them as valid
    else if (validationErrorsSet.size === 0 && invalidatedFilesSet.size > 0){
        return findings.map((finding) => {
            if(finding.status === "unverified" && invalidatedFilesSet.has(finding.relativePath)){
                return {
                    ...finding,
                    status: "stale",
                    invalidatedDate 
                }
            } else if(finding.status === "unverified"){
                return {
                    ...finding,
                    status: "valid"
                }
            }
            return {...finding}
        })
    }
    
    // case3: mark files in validationErrors as unverified
    else if(validationErrorsSet.size > 0 && invalidatedFilesSet.size === 0){
        return findings.map((finding) => {
            if(finding.status === "valid" && validationErrorsSet.has(finding.relativePath)){
                return {
                    ...finding,
                    status: "unverified"
                }
            }
            return {...finding}
        })
    }

    // case4: mark files in validationErrors as unverified and mark files in invalidatedFiles as stale
    else {
        return findings.map((finding) => {
            if(finding.status === "valid" && invalidatedFilesSet.has(finding.relativePath)){
                return {
                    ...finding,
                    status: "stale",
                    invalidatedDate 
                }
            } else if(finding.status === "valid" && validationErrorsSet.has(finding.relativePath)){
                return {
                    ...finding,
                    status: "unverified"
                }
            }
            return {...finding}
        })
    }
    
}

export const staleFindingsCleanUp = (
    currentTime: number,
    findings: findingType[],
    findingRetentionDays: number
): findingType[] => {
    return findings.filter((finding) => {
        if (finding.status === "valid") {
            return true;
        }

        if (finding.invalidatedDate === undefined) {
            return true;
        }

        return calculateTimeDifferenceInDays(
            finding.invalidatedDate,
            currentTime
        ) <= findingRetentionDays;
    });
};

export const prepareInvestigationState = async (
    projectRoot: string,
    investigationState: InvestigationStateType,
    findingRetentionDays: number
): Promise<InvestigationStateType> => {
    
    // 1. Clean up expired findings
    const currentTime = new Date().getTime()
    const updatedFindings = staleFindingsCleanUp(currentTime, investigationState.findings, findingRetentionDays)
    investigationState.findings = updatedFindings

    // 2. Clean up expired summary
    if(
        investigationState.investigationSummary.invalidatedDate 
        && 
        calculateTimeDifferenceInDays(investigationState.investigationSummary.invalidatedDate, currentTime) > findingRetentionDays
    ){
        investigationState.investigationSummary = { objective: "", executionFlow: [], openQuestions: [], assumptions: [], status: "valid" }
    }

    // 3. Detect changed and deleted files
    const { changedFiles, deletedFiles, validationErrors, updatedInspectedFiles } = await filesChangeDetection(projectRoot, investigationState.inspectedFiles)
    const invalidatedFiles = [...changedFiles, ...deletedFiles]

    // case1: mark unverified files to valid; only mark summary as valid if it is unverified
    if(validationErrors.length === 0 && invalidatedFiles.length === 0){
        const updatedFindingsInfo: updateInfoType = {
            type: "findingsStatusUpdate",
            updateFindings: updateFindingsStatus(investigationState.findings, invalidatedFiles, validationErrors)
        }

        updateInvestigationState(investigationState, updatedFindingsInfo)

        if(investigationState.investigationSummary.status === "unverified"){
            const updateSummaryStatus: updateInfoType = {
                type: "summaryStatusUpdate",
                summary: {...investigationState.investigationSummary, status: "valid" }
            }
            updateInvestigationState(investigationState, updateSummaryStatus) 
        }
    } 
    
    // case2: mark unverified files in invalidatedFiles as stale, otherwise, mark them as valid; mark summary as stale
    else if(validationErrors.length === 0 && invalidatedFiles.length > 0){
        const updatedInspectedFilesInfo: updateInfoType = {
            type: "inspectedFilesUpdate",
            inspectedFiles: updatedInspectedFiles
        }

        const updatedFindingsInfo: updateInfoType = {
            type: "findingsStatusUpdate",
            updateFindings: updateFindingsStatus(investigationState.findings, invalidatedFiles, validationErrors)
        }

        updateInvestigationState(investigationState, updatedInspectedFilesInfo)
        updateInvestigationState(investigationState, updatedFindingsInfo)

        if(investigationState.investigationSummary.status !== "stale"){
            const updateSummaryStatus: updateInfoType = {
                type: "summaryStatusUpdate",
                summary: {...investigationState.investigationSummary, status: "stale" }
            }
            updateInvestigationState(investigationState, updateSummaryStatus) 
        }
    } 

    // case3: mark files in validationErrors as unverified; only mark summary as unverified if it is valid
    else if(validationErrors.length > 0 && invalidatedFiles.length === 0){
        const updatedFindingsInfo: updateInfoType = {
            type: "findingsStatusUpdate",
            updateFindings: updateFindingsStatus(investigationState.findings, invalidatedFiles, validationErrors)
        }
        updateInvestigationState(investigationState, updatedFindingsInfo)

        if(investigationState.investigationSummary.status === "valid"){

            const updateSummaryStatus: updateInfoType = {
                type: "summaryStatusUpdate",
                summary: {...investigationState.investigationSummary, status: "unverified" }
            }
            updateInvestigationState(investigationState, updateSummaryStatus)    
        }
    } 
    
    // case4: mark files in validationErrors as unverified and mark files in invalidatedFiles as stale
    else if(invalidatedFiles.length > 0 && validationErrors.length > 0){
        const updatedInspectedFilesInfo: updateInfoType = {
            type: "inspectedFilesUpdate",
            inspectedFiles: updatedInspectedFiles
        }
        
        const updatedFindingsInfo: updateInfoType = {
            type: "findingsStatusUpdate",
            updateFindings: updateFindingsStatus(investigationState.findings, invalidatedFiles, validationErrors)
        }
        
        updateInvestigationState(investigationState, updatedInspectedFilesInfo)
        updateInvestigationState(investigationState, updatedFindingsInfo)
        if(investigationState.investigationSummary.status !== "stale"){
            const updateSummaryStatus: updateInfoType = {
                type: "summaryStatusUpdate",
                summary: {...investigationState.investigationSummary, status: "stale" }
            }
            updateInvestigationState(investigationState, updateSummaryStatus) 
        }
    } 
    return investigationState;
};