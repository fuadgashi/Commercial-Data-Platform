import { type ReactNode } from "react";
import { motion } from "framer-motion";
import { LockKeyhole } from "lucide-react";

import { ErrorText } from "@/components/error-text";
import { useSemanticModelQuery } from "@/hooks/use-semantic-model-query";
import { ViewerContext } from "@/hooks/viewer.context";
import { rowsOf } from "@/lib/rows";
import { connection, viewer } from "@/queries";

/** The roles of the model that Contoso App serves. */
const SERVED = new Set(["Admin", "SalesMarketing"]);

const NO_ACCESS = {
    title: "No access",
    body: "This app opens only for the users it is set up for. Contact your administrator.",
};

function Splash() {
    return (
        <div className="grid min-h-screen place-items-center" role="status" aria-label="Contoso">
            <motion.span
                className="text-500 leading-500 font-bold tracking-tight text-emphasis-foreground"
                initial={{ opacity: 0 }}
                animate={{ opacity: [0.35, 1, 0.35] }}
                transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
            >
                Contoso
            </motion.span>
        </div>
    );
}

/**
 * Reads `User Privilege` and `User Culture` before anything else. Shows the app only when the
 * privilege is a role the app serves; otherwise one screen and no other query. The model's
 * roles limit the rows; this gate chooses what the app shows.
 */
export function PrivilegeGate({ children }: { children: ReactNode }) {
    const { data, isLoading } = useSemanticModelQuery({ connection, query: viewer.query });

    if (isLoading || !data) return <Splash />;

    if (data.status === "error") {
        return (
            <main className="grid min-h-screen place-items-center p-6">
                <div role="alert" className="max-w-md rounded-card border border-destructive/40 bg-card p-6 text-300 leading-300 text-foreground">
                    <ErrorText message={data.error.message} />
                </div>
            </main>
        );
    }

    const row = rowsOf<viewer.Viewer>(data)[0];
    const culture = row?.culture ?? "en-US";
    const privilege = row?.privilege ?? null;

    if (!privilege || !SERVED.has(privilege)) {
        const text = NO_ACCESS;
        return (
            <main className="grid min-h-screen place-items-center p-6">
                <div className="max-w-sm text-center">
                    <LockKeyhole aria-hidden="true" className="mx-auto mb-6 icon-size-600 text-signal" />
                    <h1 className="mb-3 text-hero-800 leading-hero-800 font-bold tracking-tight text-emphasis-foreground">
                        {text.title}
                    </h1>
                    <p className="text-400 leading-400 text-muted-foreground">{text.body}</p>
                </div>
            </main>
        );
    }

    return <ViewerContext.Provider value={{ privilege, culture }}>{children}</ViewerContext.Provider>;
}
