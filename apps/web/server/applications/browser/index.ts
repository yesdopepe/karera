import type { Posting } from "../posting";
import type { FormAdapter } from "./adapter";
import { greenhouseV1 } from "./greenhouse-v1";
import { leverV1 } from "./lever-v1";

const adapters: Record<Posting["provider"], FormAdapter> = { greenhouse: greenhouseV1, lever: leverV1 };
export const adapterFor = ({ provider }: Posting): FormAdapter => adapters[provider];
