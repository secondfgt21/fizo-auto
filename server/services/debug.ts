export interface DebugState {
    novelId: number | null;
    novelName: string;
    chapterNumber: number | null;
    chapterName: string;
    totalSteps: number;
    currentStepIndex: number;
    currentStepName: string;
    currentAction: string;
    waitingSelector: string;
    timeoutCounter: number;
    retryCounter: number;
    maxRetries: number;
    browserConsole: any[];
    networkRequests: any[];
    timeline: { name: string; durationMs: number; status: 'success' | 'failed' | 'running' }[];
    error: any | null;
    errorScreenshotUrl: string | null;
    errorHtmlUrl: string | null;
    isDeveloperMode: boolean;
}

export const defaultDebugState: DebugState = {
    novelId: null,
    novelName: '',
    chapterNumber: null,
    chapterName: '',
    totalSteps: 12,
    currentStepIndex: 0,
    currentStepName: '',
    currentAction: '',
    waitingSelector: '',
    timeoutCounter: 0,
    retryCounter: 0,
    maxRetries: 1,
    browserConsole: [],
    networkRequests: [],
    timeline: [],
    error: null,
    errorScreenshotUrl: null,
    errorHtmlUrl: null,
    isDeveloperMode: false
};

export const globalDebugState = { ...defaultDebugState };

export function resetDebugState() {
    Object.assign(globalDebugState, defaultDebugState, { isDeveloperMode: globalDebugState.isDeveloperMode });
}
