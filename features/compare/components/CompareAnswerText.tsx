import { Fragment, memo } from "react";

// Preserve the original string, including newlines and bidirectional text.
// Avoid suggesting a word-level diff when paragraphs cannot be aligned.
export function alignableAnswers(original: string, answer: string) {
  if (!original || !answer || original === answer || original.length + answer.length > 24000) return false;
  const source = original.split("\n");
  const lines = answer.split("\n");
  return source.length === lines.length && lines.some((line, i) => line && source[i] !== line);
}

export const CompareAnswerText = memo(function CompareAnswerText({
  content,
  reference,
  highlight,
}: {
  content: string;
  reference: string;
  highlight: boolean;
}) {
  if (!highlight || !alignableAnswers(reference, content)) return <>{content}</>;
  const lines = reference.split("\n");
  return (
    <>
      {content.split("\n").map((line, i) => (
        <Fragment key={i}>
          {i > 0 && "\n"}
          {lines[i] === line || !line ? line : <mark>{line}</mark>}
        </Fragment>
      ))}
    </>
  );
});
