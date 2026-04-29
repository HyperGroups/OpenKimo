import { createContext } from "react";

export type CodeBlockContextType = {
  code: string;
};

export const CodeBlockContext = createContext<CodeBlockContextType>({
  code: "",
});
