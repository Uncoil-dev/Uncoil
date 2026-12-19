"use client";

import { createContext, useContext } from "react";

/** "<userId>:<activeOrganizationId>" for the signed-in identity, or null when signed out. */
export const AuthIdentityContext = createContext<string | null>(null);

export function useAuthIdentity() { return useContext(AuthIdentityContext); }
