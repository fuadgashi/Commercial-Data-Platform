import { createContext, useContext } from "react";
import type { Viewer } from "@/queries/app/viewer";

export const ViewerContext = createContext<Viewer>({ privilege: null, culture: "en-US" });

/** The signed-in viewer, as the privilege gate read the viewer from the model. */
export function useViewer(): Viewer {
    return useContext(ViewerContext);
}
