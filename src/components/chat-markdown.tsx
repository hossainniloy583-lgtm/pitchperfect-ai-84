import ReactMarkdown from "react-markdown";
import { safeChatUrl } from "@/lib/chat-ui";

export function ChatMarkdown({ body, mine = false }: { body: string; mine?: boolean }) {
  return <div className={`chat-markdown ${mine ? "chat-mention-me" : ""}`}><ReactMarkdown skipHtml urlTransform={url => safeChatUrl(url) ?? ""} components={{
    a: ({ href, children }) => href ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
    img: ({ alt }) => <span>{alt}</span>,
    p: ({ children }) => <p>{children}</p>,
  }}>{body.replace(/(^|\s)(@[\w.@-]+)/g, "$1**$2**")}</ReactMarkdown></div>;
}