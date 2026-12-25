import { useViewer } from "@/hooks/viewer.context";
import { words } from "@/lib/format";

/** The text of a query that failed: what happened in the language of the user, with the message of Fabric under it. */
export function ErrorText({ message }: { message: string }) {
    const { culture } = useViewer();
    return (
        <>
            {words(culture).loadFailed}
            <span className="mt-1 block text-100 leading-100 break-words text-muted-foreground">{message}</span>
        </>
    );
}
