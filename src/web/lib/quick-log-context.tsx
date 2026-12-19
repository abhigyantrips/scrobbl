import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import type {
  ConsumptionLogWithItem,
  MediaItem,
  MediaKind,
} from "../../shared/types";

export type QuickLogOpenOptions = {
  kind?: MediaKind;
  presetItem?: MediaItem;
  editLog?: ConsumptionLogWithItem;
};

type QuickLogContextValue = {
  isOpen: boolean;
  options: QuickLogOpenOptions;
  openQuickLog: (opts?: QuickLogOpenOptions) => void;
  closeQuickLog: () => void;
};

const QuickLogContext = createContext<QuickLogContextValue | null>(null);

export function QuickLogProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [options, setOptions] = useState<QuickLogOpenOptions>({});

  const openQuickLog = useCallback((opts: QuickLogOpenOptions = {}) => {
    setOptions(opts);
    setIsOpen(true);
  }, []);

  const closeQuickLog = useCallback(() => {
    setIsOpen(false);
    setOptions({});
  }, []);

  return (
    <QuickLogContext.Provider
      value={{ isOpen, options, openQuickLog, closeQuickLog }}
    >
      {children}
    </QuickLogContext.Provider>
  );
}

export function useQuickLog(): QuickLogContextValue {
  const ctx = useContext(QuickLogContext);
  if (!ctx) {
    throw new Error("useQuickLog must be used inside QuickLogProvider");
  }
  return ctx;
}
