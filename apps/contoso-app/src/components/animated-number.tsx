import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

interface AnimatedNumberProps {
    value: number | null;
    format: (value: number | null) => string;
    className?: string;
}

/** A number that shows its value at once; a new value fades in over the old one, with no counting. */
export function AnimatedNumber({ value, format, className }: AnimatedNumberProps) {
    const reduce = useReducedMotion();
    const text = format(value);
    return (
        <span className={className} style={{ display: "grid" }}>
            <AnimatePresence initial={false} mode="popLayout">
                <motion.span
                    key={text}
                    style={{ gridArea: "1 / 1" }}
                    initial={reduce ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={reduce ? undefined : { opacity: 0 }}
                    transition={{ duration: 0.15 }}
                >
                    {text}
                </motion.span>
            </AnimatePresence>
        </span>
    );
}
