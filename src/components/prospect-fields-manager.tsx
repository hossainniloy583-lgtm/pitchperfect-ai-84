import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ScopeInput } from "@/lib/rover-scope";
import { listProspectFields, saveProspectCustomField, saveProspectFieldValues, saveProspectTag, deleteProspectCustomField, deleteProspectTag } from "@/lib/prospect-fields.functions";
import { CUSTOM_FIELD_TYPES, type CustomFieldType } from "@/lib/prospect-fields";

export function ProspectFieldsManager({ scope, role, prospect, onChanged }: { scope: ScopeInput; role?: string | null; prospect?: { id: string; tags: string[]; custom_fields: Record<string, unknown> }; onChanged?: () => void }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["prospect-fields", scope], queryFn: () => listProspectFields({ data: { scope } }) });
  const [tag, setTag] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<CustomFieldType>("text");
  const [options, setOptions] = useState("");
  const canManage = !scope || ["owner", "admin", "manager"].includes(role ?? "");
  const invalidate = async () => { await queryClient.invalidateQueries({ queryKey: ["prospect-fields"] }); onChanged?.(); };
  const run = async (work: () => Promise<unknown>) => { try { await work(); await invalidate(); } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save."); } };

  return <div className="space-y-5 text-sm">
    {canManage && <div className="grid gap-3 md:grid-cols-2">
      <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void run(async () => { await saveProspectTag({ data: { name: tag, scope } }); setTag(""); }); }}>
        <label className="font-medium">New tag</label><div className="flex gap-2"><Input aria-label="New tag" value={tag} onChange={(event) => setTag(event.target.value)} maxLength={60} /><Button size="sm" disabled={!tag.trim()}>Add</Button></div>
      </form>
      <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void run(async () => { await saveProspectCustomField({ data: { name, fieldType: type, options: type === "select" ? options.split(",").map((item) => item.trim()).filter(Boolean) : [], scope } }); setName(""); setOptions(""); }); }}>
        <label className="font-medium">New custom field</label><div className="flex flex-wrap gap-2"><Input aria-label="Custom field name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} /><Select value={type} onValueChange={(value) => setType(value as CustomFieldType)}><SelectTrigger aria-label="Custom field type" className="w-32"><SelectValue /></SelectTrigger><SelectContent>{CUSTOM_FIELD_TYPES.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select>{type === "select" && <Input aria-label="Select options" placeholder="One, Two, Three" value={options} onChange={(event) => setOptions(event.target.value)} />}<Button size="sm" disabled={!name.trim()}>Add field</Button></div>
      </form>
    </div>}
    <div className="flex flex-wrap gap-2">{(data?.tags ?? []).map((item) => <span key={item.id} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs">{item.name}{canManage && <button aria-label={`Delete tag ${item.name}`} onClick={() => void run(() => deleteProspectTag({ data: { id: item.id, name: item.name, scope } }))}>×</button>}</span>)}</div>
    {(data?.definitions ?? []).length > 0 && <ul className="space-y-1 text-xs text-muted-foreground">{(data?.definitions ?? []).map((field) => <li key={field.id} className="flex justify-between gap-2"><span>{field.name} · {field.field_type}</span>{canManage && <button className="text-destructive" onClick={() => void run(() => deleteProspectCustomField({ data: { id: field.id, scope } }))}>Delete definition</button>}</li>)}</ul>}
    {prospect && <form className="space-y-4 border-t border-border pt-4" onSubmit={(event) => {
      event.preventDefault(); const form = new FormData(event.currentTarget); const values: Record<string, unknown> = {};
      for (const field of data?.definitions ?? []) values[field.id] = form.get(`field-${field.id}`);
      const tags = (data?.tags ?? []).filter((item) => form.get(`tag-${item.id}`) === "on").map((item) => item.name);
      void run(() => saveProspectFieldValues({ data: { prospectId: prospect.id, tags, values, scope } }));
    }}>
      <fieldset><legend className="mb-2 font-medium">Tags</legend><div className="flex flex-wrap gap-3">{(data?.tags ?? []).map((item) => <label key={item.id} className="flex items-center gap-1.5"><input type="checkbox" name={`tag-${item.id}`} defaultChecked={prospect.tags.includes(item.name)} />{item.name}</label>)}</div></fieldset>
      <div className="grid gap-3 sm:grid-cols-2">{(data?.definitions ?? []).map((field) => <label key={field.id} className="space-y-1 text-xs"><span>{field.name}</span>{field.field_type === "select" ? <select name={`field-${field.id}`} defaultChecked={false} defaultValue={String(prospect.custom_fields[field.id] ?? "")} className="flex h-10 w-full rounded-md border border-input bg-background px-3"><option value="">Not set</option>{field.options.map((option) => <option key={option}>{option}</option>)}</select> : <Input name={`field-${field.id}`} type={field.field_type === "number" ? "number" : field.field_type === "date" ? "date" : "text"} defaultValue={String(prospect.custom_fields[field.id] ?? "")} />}</label>)}</div>
      <Button size="sm">Save prospect fields</Button>
    </form>}
  </div>;
}
