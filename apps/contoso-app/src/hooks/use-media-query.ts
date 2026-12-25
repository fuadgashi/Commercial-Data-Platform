import { useEffect, useState } from "react";

/** Whether the window meets a media query, kept in step while the window changes. */
export function useMediaQuery(query: string): boolean {
    const [matches, setMatches] = useState(() => typeof window.matchMedia === "function" && window.matchMedia(query).matches);
    useEffect(() => {
        if (typeof window.matchMedia !== "function") return;
        const list = window.matchMedia(query);
        const onChange = () => setMatches(list.matches);
        onChange();
        list.addEventListener("change", onChange);
        return () => list.removeEventListener("change", onChange);
    }, [query]);
    return matches;
}
