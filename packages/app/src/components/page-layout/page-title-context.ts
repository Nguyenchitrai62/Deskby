import { createContext } from "react";

/** The title the page already shows, so a section with the same name does not repeat it. */
export const PageTitleContext = createContext<string | undefined>(undefined);
