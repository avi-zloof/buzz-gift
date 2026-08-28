import { useMutation, useQueryClient } from "@tanstack/react-query";

import { relayClient } from "@/shared/api/relayClient";
import { signRelayEvent } from "@/shared/api/tauri";
import {
  KIND_DELETION,
  KIND_GIT_ISSUE,
  KIND_GIT_STATUS_CLOSED,
  KIND_GIT_STATUS_DRAFT,
  KIND_GIT_STATUS_MERGED,
  KIND_GIT_STATUS_OPEN,
} from "@/shared/constants/kinds";
import type { Repository as Project } from "./hooks";
import { buildGitIssueTags } from "./projectIssues.mjs";
import type { ProjectIssue, ProjectIssueStatus } from "./projectIssues.d.mts";
import type { ProjectTaskCategory } from "./projectTaskCategories";

type CreateProjectIssueInput = {
  title: string;
  body: string;
  category?: ProjectTaskCategory;
};

export const ISSUE_STATUS_KIND: Record<ProjectIssueStatus, number> = {
  Triage: KIND_GIT_STATUS_DRAFT,
  Backlog: KIND_GIT_STATUS_OPEN,
  "In Progress": KIND_GIT_STATUS_OPEN,
  "In Review": KIND_GIT_STATUS_OPEN,
  Done: KIND_GIT_STATUS_MERGED,
  Closed: KIND_GIT_STATUS_CLOSED,
};

export const ISSUE_STATUS_TAG: Partial<Record<ProjectIssueStatus, string>> = {
  Backlog: "backlog",
  "In Progress": "in-progress",
  "In Review": "in-review",
  Triage: "triage",
};

export async function publishProjectIssue(
  project: Project,
  input: CreateProjectIssueInput,
) {
  const event = await signRelayEvent({
    kind: KIND_GIT_ISSUE,
    content: input.body.trim(),
    tags: buildGitIssueTags({
      repoAddress: project.repoAddress,
      repoOwner: project.owner,
      title: input.title,
      labels: [input.category ?? "issue"],
    }),
  });
  await relayClient.publishEvent(
    event,
    "Timed out creating task.",
    "Failed to create task.",
  );
  return event.id;
}

export function useCreateProjectIssueMutation(
  project: Project | null | undefined,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProjectIssueInput) => {
      if (!project) throw new Error("No project selected.");
      return publishProjectIssue(project, input);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["project", project?.id ?? "none", "issues"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["projects", "work-items"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["projects", "activity-summaries"],
        }),
      ]);
    },
  });
}

export async function updateProjectIssueStatus({
  issue,
  project,
  status,
}: {
  issue: ProjectIssue;
  project: Project;
  status: ProjectIssueStatus;
}) {
  const kind = ISSUE_STATUS_KIND[status];
  const tag = ISSUE_STATUS_TAG[status];
  const tags: string[][] = [
    ["e", issue.id, "", "root"],
    ["a", project.repoAddress],
    ["p", project.owner.toLowerCase()],
    ["p", issue.author.toLowerCase()],
  ];
  if (tag) {
    tags.push(["t", tag]);
  }

  const event = await signRelayEvent({
    kind,
    content: "",
    tags,
  });

  await relayClient.publishEvent(
    event,
    "Timed out updating task status.",
    "Failed to update task status.",
  );
  return event.id;
}

export function useUpdateProjectIssueStatusMutation(
  project: Project | null | undefined,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      issue,
      status,
    }: {
      issue: ProjectIssue;
      status: ProjectIssueStatus;
    }) => {
      if (!project) throw new Error("No project selected.");
      return updateProjectIssueStatus({ issue, project, status });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["project", project?.id ?? "none", "issues"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["projects", "work-items"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["projects", "activity-summaries"],
        }),
      ]);
    },
  });
}

export async function deleteProjectIssue({
  issue,
  project,
}: {
  issue: ProjectIssue;
  project: Project;
}) {
  const event = await signRelayEvent({
    kind: KIND_DELETION,
    content: `Delete task ${issue.title}`,
    tags: [
      ["e", issue.id],
      ["a", project.repoAddress],
      ["p", project.owner.toLowerCase()],
    ],
  });

  await relayClient.publishEvent(
    event,
    "Timed out deleting task.",
    "Failed to delete task.",
  );
  return event.id;
}

export function useDeleteProjectIssueMutation(
  project: Project | null | undefined,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (issue: ProjectIssue) => {
      if (!project) throw new Error("No project selected.");
      return deleteProjectIssue({ issue, project });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["project", project?.id ?? "none", "issues"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["projects", "work-items"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["projects", "activity-summaries"],
        }),
      ]);
    },
  });
}
