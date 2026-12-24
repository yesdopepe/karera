"use client";

import { createContext } from "react";

/** True inside a SidePanel. The panel already names the record and has its own way back. */
export const InPanel = createContext(false);
