/** Pull a JSON value out of a completion that may include fences or a reasoning preamble. */
export function extractJson(text: string): unknown {
  const stripped = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fenced = stripped.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const source = fenced?.[1] ?? stripped;
  const objectAt = source.indexOf("{");
  const arrayAt = source.indexOf("[");
  if (arrayAt !== -1 && (objectAt === -1 || arrayAt < objectAt)) {
    const arrayEnd = source.lastIndexOf("]");
    if (arrayEnd > arrayAt) return JSON.parse(source.slice(arrayAt, arrayEnd + 1));
  }
  const end = source.lastIndexOf("}");
  if (objectAt === -1 || end <= objectAt) throw new Error("no JSON object in completion");
  return JSON.parse(source.slice(objectAt, end + 1));
}
