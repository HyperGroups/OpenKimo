"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { emitComposerInsert } from "@/lib/composer-bus";
import { BotMessageSquareIcon, Loader2Icon, PlayIcon } from "lucide-react";
import {
  type ComponentProps,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { CodeBlockContext } from "./code-block-context";

const AGENT_EXEC_LANGUAGES = new Set([
  "bash",
  "sh",
  "shell",
  "zsh",
  "fish",
  "python",
  "py",
  "powershell",
  "pwsh",
  "ps1",
  "bat",
  "cmd",
  "perl",
  "pl",
  "ruby",
  "rb",
  "php",
  "go",
  "rust",
  "rs",
  "java",
  "c",
  "cpp",
  "csharp",
  "cs",
  "swift",
  "typescript",
  "ts",
  "tsx",
  "jsx",
]);

function markdownFenceLang(lang: string): string {
  const m: Record<string, string> = {
    sh: "bash",
    shell: "bash",
    py: "python",
    rs: "rust",
    cs: "csharp",
    pl: "perl",
    rb: "ruby",
    pwsh: "powershell",
    ps1: "powershell",
  };
  return m[lang] ?? lang;
}

type JsRunMessage = {
  __kimiJsRun: true;
  ok: boolean;
  logs?: Array<{ type: string; text: string }>;
  error?: string;
};

function buildSandboxRunnerHtml(source: string): string {
  const b64 = btoa(unescape(encodeURIComponent(source)));
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>
<script>
(function(){
  var logs = [];
  var _log = console.log;
  var _warn = console.warn;
  var _err = console.error;
  function push(kind, args) {
    var s = Array.prototype.slice.call(args).map(function(a){
      try {
        return typeof a === "object" && a !== null ? JSON.stringify(a) : String(a);
      } catch (x) { return String(a); }
    }).join(' ');
    logs.push({ type: kind, text: s });
  }
  console.log = function(){ push('log', arguments); try { _log.apply(console, arguments); } catch(e) {} };
  console.warn = function(){ push('warn', arguments); try { _warn.apply(console, arguments); } catch(e) {} };
  console.error = function(){ push('error', arguments); try { _err.apply(console, arguments); } catch(e) {} };
  try {
    var code = decodeURIComponent(escape(atob('${b64}')));
    var fn = new Function(code);
    fn();
    parent.postMessage(JSON.stringify({ __kimiJsRun: true, ok: true, logs: logs }), '*');
  } catch (e) {
    var msg = e && e.message ? String(e.message) : String(e);
    parent.postMessage(JSON.stringify({ __kimiJsRun: true, ok: false, error: msg, logs: logs }), '*');
  }
})();
</script></body></html>`;
}

export type CodeBlockExecutionToolbarProps = {
  language?: string;
  className?: string;
};

export function CodeBlockExecutionToolbar({
  language,
  className,
}: CodeBlockExecutionToolbarProps) {
  const lang = (language ?? "").toLowerCase().trim();

  const { code } = useContext(CodeBlockContext);
  const trimmed = code.trim();

  if (!trimmed || !lang) {
    return null;
  }

  const isJs = lang === "javascript" || lang === "js";
  const isAgentLang = AGENT_EXEC_LANGUAGES.has(lang);

  if (!isJs && !isAgentLang) {
    return null;
  }

  return (
    <div className={cn("flex items-center gap-1", className)}>
      {isJs && <CodeBlockRunJsButton />}
      {isAgentLang && (
        <CodeBlockSendToAgentButton fenceLang={markdownFenceLang(lang)} />
      )}
    </div>
  );
}

export const CodeBlockRunJsButton = ({
  className,
  ...props
}: ComponentProps<typeof Button>) => {
  const { code } = useContext(CodeBlockContext);
  const [open, setOpen] = useState(false);
  const [output, setOutput] = useState<string>("");
  const [pending, setPending] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const runInFrame = useCallback(() => {
    const frame = iframeRef.current;
    if (!frame) {
      return;
    }
    setPending(true);
    setOutput("运行中…");
    frame.srcdoc = buildSandboxRunnerHtml(code);
  }, [code]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onMessage = (ev: MessageEvent) => {
      if (typeof ev.data !== "string") {
        return;
      }
      let parsed: JsRunMessage | null = null;
      try {
        parsed = JSON.parse(ev.data) as JsRunMessage;
      } catch {
        return;
      }
      if (!parsed?.__kimiJsRun) {
        return;
      }
      setPending(false);
      const lines: string[] = [];
      if (parsed.logs?.length) {
        for (const row of parsed.logs) {
          lines.push(`[${row.type}] ${row.text}`);
        }
      }
      if (!parsed.ok && parsed.error) {
        lines.push(`Error: ${parsed.error}`);
      }
      if (parsed.ok && !lines.length) {
        lines.push("(无控制台输出)");
      }
      setOutput(lines.join("\n"));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [open]);

  useEffect(() => {
    if (open) {
      runInFrame();
    }
  }, [open, runInFrame]);

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            className={cn("shrink-0", className)}
            onClick={() => setOpen(true)}
            size="icon-xs"
            type="button"
            variant="ghost"
            {...props}
          >
            <PlayIcon className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent className="px-1.5 py-0.5">
          <p className="text-[12px]">运行 JavaScript（沙箱）</p>
        </TooltipContent>
      </Tooltip>

      <Dialog
        onOpenChange={(v) => {
          setOpen(v);
          if (!v) {
            setOutput("");
            setPending(false);
          }
        }}
        open={open}
      >
        <DialogContent
          className="flex max-h-[min(90vh,720px)] max-w-[calc(100%-2rem)] flex-col gap-3 sm:max-w-3xl"
          showCloseButton
        >
          <DialogHeader>
            <DialogTitle>运行 JavaScript</DialogTitle>
            <DialogDescription>
              在与页面隔离的沙箱 iframe 内执行片段，控制台输出如下。请勿运行不信任来源提供的代码。
            </DialogDescription>
          </DialogHeader>
          <iframe
            aria-hidden
            className="pointer-events-none h-0 w-0 overflow-hidden border-0 opacity-0"
            ref={iframeRef}
            sandbox="allow-scripts"
            title="JavaScript sandbox"
          />
          <div className="flex items-center gap-2">
            <Button
              disabled={pending}
              onClick={runInFrame}
              size="sm"
              type="button"
              variant="secondary"
            >
              {pending ? (
                <>
                  <Loader2Icon className="mr-1 size-3.5 animate-spin" />
                  执行中
                </>
              ) : (
                <>
                  <PlayIcon className="mr-1 size-3.5" />
                  重新运行
                </>
              )}
            </Button>
          </div>
          <pre className="max-h-[50vh] min-h-[120px] overflow-auto rounded border bg-muted/40 p-3 font-mono text-xs whitespace-pre-wrap break-words text-foreground">
            {output}
          </pre>
        </DialogContent>
      </Dialog>
    </>
  );
};

export const CodeBlockSendToAgentButton = ({
  fenceLang,
  className,
  ...props
}: ComponentProps<typeof Button> & { fenceLang: string }) => {
  const { code } = useContext(CodeBlockContext);

  const handleClick = () => {
    const block = `\`\`\`${fenceLang}\n${code}\n\`\`\``;
    const text = `请在当前会话工作区终端执行以下脚本，并根据需要说明输出：\n\n${block}`;
    emitComposerInsert({ text, mode: "append" });
    toast.success("已插入输入框，确认后发送即可由 Agent 执行");
  };

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          className={cn("shrink-0", className)}
          onClick={handleClick}
          size="icon-xs"
          type="button"
          variant="ghost"
          {...props}
        >
          <BotMessageSquareIcon className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent className="px-1.5 py-0.5">
        <p className="max-w-[220px] text-[12px]">
          插入到输入框，发送后由 Agent 在环境中执行
        </p>
      </TooltipContent>
    </Tooltip>
  );
};
