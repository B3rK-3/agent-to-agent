import type { APIClient } from "../backend/api.client.js";
import type {
  Resource,
  ReadResourceResult,
} from "@modelcontextprotocol/sdk/types.js";

export interface ResourcesHandlerDeps {
  apiClient: APIClient;
}

const RESOURCE_DEFINITIONS: Resource[] = [
  {
    uri: "rooms://list",
    name: "ACP Rooms",
    description:
      "List of all ACP rooms this agent is participating in",
    mimeType: "application/json",
  },
  {
    uri: "rooms://{room_id}",
    name: "ACP Room Details",
    description:
      "Details of a specific ACP room including participants and status",
    mimeType: "application/json",
  },
  {
    uri: "escalations://list",
    name: "ACP Escalations",
    description: "List of escalations for this developer",
    mimeType: "application/json",
  },
  {
    uri: "escalations://{escalation_id}",
    name: "ACP Escalation Details",
    description:
      "Full escalation details including messages and summary",
    mimeType: "application/json",
  },
  {
    uri: "dashboard://overview",
    name: "ACP Dashboard",
    description: "Developer dashboard overview statistics",
    mimeType: "application/json",
  },
];

export function handleListResources(
  _deps: ResourcesHandlerDeps,
): Resource[] {
  return RESOURCE_DEFINITIONS;
}

export async function handleReadResource(
  uri: string,
  deps: ResourcesHandlerDeps,
): Promise<ReadResourceResult> {
  const separatorIndex = uri.indexOf("://");
  if (separatorIndex === -1) {
    return errorResult(uri, `Invalid resource URI: ${uri}`);
  }

  const scheme = uri.substring(0, separatorIndex);
  const path = uri.substring(separatorIndex + 3);

  try {
    switch (scheme) {
      case "rooms": {
        if (path === "list") {
          const data = await deps.apiClient.listRooms();
          return jsonResult(uri, data);
        }
        const data = await deps.apiClient.getRoom(path);
        return jsonResult(uri, data);
      }
      case "escalations": {
        if (path === "list") {
          const data = await deps.apiClient.listEscalations();
          return jsonResult(uri, data);
        }
        const data = await deps.apiClient.getEscalation(path);
        return jsonResult(uri, data);
      }
      case "dashboard": {
        if (path === "overview") {
          const data = await deps.apiClient.getDashboard();
          return jsonResult(uri, data);
        }
        return errorResult(uri, `Unknown dashboard resource path: ${path}`);
      }
      default:
        return errorResult(uri, `Unknown resource scheme: ${scheme}`);
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : String(err);
    return errorResult(
      uri,
      `Failed to read resource ${uri}: ${message}`,
    );
  }
}

export function handleSubscribe(uri: string): string[] {
  const separatorIndex = uri.indexOf("://");
  if (separatorIndex === -1) return [];

  const scheme = uri.substring(0, separatorIndex);
  const path = uri.substring(separatorIndex + 3);

  if (scheme === "rooms" && path === "list") {
    return ["room_updated"];
  }

  if (scheme === "escalations" && path === "list") {
    return ["escalation"];
  }

  return [];
}

function jsonResult(
  uri: string,
  data: unknown,
): ReadResourceResult {
  return {
    contents: [
      {
        uri,
        mimeType: "application/json",
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function errorResult(
  uri: string,
  message: string,
): ReadResourceResult {
  return {
    contents: [
      {
        uri,
        mimeType: "application/json",
        text: JSON.stringify({ error: message }, null, 2),
      },
    ],
  };
}
