import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { AppShell, useMyContext } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { COUNTRIES, INDUSTRIES, isValidUrl, normalizeUrl } from "@/lib/prospectiq";
import { createProspect } from "@/lib/prospects.functions";
import { analyzeProspect } from "@/lib/analysis.functions";
import { AnalyzingOverlay, describeAnalysisError } from "@/components/analyze";

export const Route = createFileRoute("/_authenticated/prospects/new")({
  head: () => ({
    meta: [
      { title: "Analyze a Prospect — ProspectIQ AI" },
      {
        name: "description",
        content: "Add a business and let ProspectIQ AI audit its digital presence.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Analyze a Prospect — ProspectIQ AI" },
      { property: "og:description", content: "Add a business and generate an opportunity report." },
    ],
  }),
  component: NewProspect;
});

function NewProspect() {
  return null;
}
