import { findingType, inspectedFilesType } from "../utils/utilTypes"
import fs from "node:fs/promises"
import { calculateTimeDifferenceInDays, generateFileContentHash } from "../utils/utilsFunctions";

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
