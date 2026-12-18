export interface BeyDefinition {
  parts: string[];
}

export interface PartCategory {
  "type-id": string;
  name: string;
  "sort-order": number;
  enabled: boolean;
  "next-part-number"?: number;
}

export interface PartEntry {
  "part-id": string;
  "type-id": string;
  "part-name-id": string;
  name: string;
  enabled: boolean;
}

export interface PartsData {
  version: number;
  "updated-at": string;
  categories: PartCategory[];
  parts: PartEntry[];
}

export interface NoticeEntry {
  "notice-id": string;
  "published-on": string;
  title: string;
  url: string;
  "created-at": string;
  "updated-at": string;
}

export interface NoticesData {
  version: number;
  "generated-at": string;
  notices: NoticeEntry[];
}
