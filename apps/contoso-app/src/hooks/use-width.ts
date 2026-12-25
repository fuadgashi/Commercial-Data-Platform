import { useEffect, useState } from "react";

/**
 * The width of an element, followed as it changes, from whenever the element appears: pass the
 * first value as the element's `ref`. A chart drawn at its real width keeps its dots round and its
 * text sharp.
 */
export function useWidth(): [(element: HTMLElement | null) => void, number] {
    const [element, setElement] = useState<HTMLElement | null>(null);
    const [width, setWidth] = useState(0);
    useEffect(() => {
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
        observer.observe(element);
        return () => observer.disconnect();
    }, [element]);
    return [setElement, width];
}
