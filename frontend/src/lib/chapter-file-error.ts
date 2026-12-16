export interface FileOpenErrorFeedback {
  message: string;
  actionType?: "reupload" | "retry" | "join" | "signin";
}

export function getFileOpenErrorFeedback(status: number): FileOpenErrorFeedback {
  if (status === 401) {
    return {
      message: "Your session has expired. Please sign in again to open this file.",
      actionType: "signin",
    };
  }
  if (status === 403) {
    return {
      message: "Only course members can view this content. Join this course to view.",
      actionType: "join",
    };
  }
  if (status === 404) {
    return {
      message: "This file is missing on the server.",
      actionType: "reupload",
    };
  }
  if (status >= 500) {
    return {
      message: "Server error while loading this file. Please try again.",
      actionType: "retry",
    };
  }
  return {
    message: `Could not open this file (HTTP ${status}).`,
    actionType: "retry",
  };
}
