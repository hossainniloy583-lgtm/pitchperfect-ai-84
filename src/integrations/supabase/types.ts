export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      agency_billing_settings: {
        Row: {
          analysis_unit_cost: number | null
          currency: string
          lead_reveal_unit_cost: number | null
          org_id: string
          outreach_unit_cost: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          analysis_unit_cost?: number | null
          currency?: string
          lead_reveal_unit_cost?: number | null
          org_id: string
          outreach_unit_cost?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          analysis_unit_cost?: number | null
          currency?: string
          lead_reveal_unit_cost?: number | null
          org_id?: string
          outreach_unit_cost?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agency_billing_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      agency_portal_domains: {
        Row: {
          created_at: string
          created_by: string
          domain: string
          failure_reason: string | null
          last_checked_at: string | null
          org_id: string
          status: string
          updated_at: string
          verification_token: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          domain: string
          failure_reason?: string | null
          last_checked_at?: string | null
          org_id: string
          status?: string
          updated_at?: string
          verification_token: string
          verified_at?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          domain?: string
          failure_reason?: string | null
          last_checked_at?: string | null
          org_id?: string
          status?: string
          updated_at?: string
          verification_token?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agency_portal_domains_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      agency_tasks: {
        Row: {
          assignee: string | null
          completed_at: string | null
          created_at: string
          due_date: string | null
          id: string
          kind: string
          prospect_id: string | null
          status: string
          title: string
          updated_at: string
          user_id: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          assignee?: string | null
          completed_at?: string | null
          created_at?: string
          due_date?: string | null
          id?: string
          kind?: string
          prospect_id?: string | null
          status?: string
          title: string
          updated_at?: string
          user_id: string
          workspace_id?: string | null
        }
        Update: {
          assignee?: string | null
          completed_at?: string | null
          created_at?: string
          due_date?: string | null
          id?: string
          kind?: string
          prospect_id?: string | null
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agency_tasks_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agency_tasks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "client_workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      agency_usage_alerts: {
        Row: {
          created_at: string
          id: string
          kind: string
          notified_at: string | null
          org_id: string
          period: string
          quota_limit: number
          space_id: string | null
          threshold: number
          used: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          notified_at?: string | null
          org_id: string
          period: string
          quota_limit: number
          space_id?: string | null
          threshold: number
          used: number
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          notified_at?: string | null
          org_id?: string
          period?: string
          quota_limit?: number
          space_id?: string | null
          threshold?: number
          used?: number
        }
        Relationships: [
          {
            foreignKeyName: "agency_usage_alerts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agency_usage_alerts_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      agency_weekly_briefs: {
        Row: {
          created_at: string
          message_id: string | null
          org_id: string
          user_id: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          message_id?: string | null
          org_id: string
          user_id: string
          week_start: string
        }
        Update: {
          created_at?: string
          message_id?: string | null
          org_id?: string
          user_id?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "agency_weekly_briefs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agency_weekly_briefs_org_id_user_id_fkey"
            columns: ["org_id", "user_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["org_id", "user_id"]
          },
        ]
      }
      agent_action_approvals: {
        Row: {
          action_type: string
          body: string
          created_at: string
          id: string
          mission_id: string
          status: string
          task_id: string | null
          updated_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          action_type: string
          body: string
          created_at?: string
          id?: string
          mission_id: string
          status?: string
          task_id?: string | null
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          action_type?: string
          body?: string
          created_at?: string
          id?: string
          mission_id?: string
          status?: string
          task_id?: string | null
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "agent_action_approvals_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_action_approvals_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "agent_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_artifacts: {
        Row: {
          agent: string
          approval_version: number
          body: string
          created_at: string
          data: NonNullable<Json>
          id: string
          kind: string
          mission_id: string
          org_id: string | null
          space_id: string | null
          status: string
          title: string
          updated_at: string
          used_knowledge: string[]
          user_id: string
          verdict: string | null
        }
        ComputedFields: never
        Insert: {
          agent: string
          approval_version?: number
          body?: string
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          kind: string
          mission_id: string
          org_id?: string | null
          space_id?: string | null
          status?: string
          title: string
          updated_at?: string
          used_knowledge?: string[]
          user_id: string
          verdict?: string | null
        }
        Update: {
          agent?: string
          approval_version?: number
          body?: string
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          kind?: string
          mission_id?: string
          org_id?: string | null
          space_id?: string | null
          status?: string
          title?: string
          updated_at?: string
          used_knowledge?: string[]
          user_id?: string
          verdict?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_artifacts_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_artifacts_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_artifacts_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      agent_draft_edits: {
        Row: {
          after_body: string
          agent_id: string
          artifact_id: string | null
          before_body: string
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          after_body: string
          agent_id: string
          artifact_id?: string | null
          before_body: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          after_body?: string
          agent_id?: string
          artifact_id?: string | null
          before_body?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_events: {
        Row: {
          chain_depth: number
          created_at: string
          dedupe_key: string
          expires_at: string
          id: string
          kind: string
          origin: string
          payload: NonNullable<Json>
          processed_at: string | null
          prospect_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chain_depth?: number
          created_at?: string
          dedupe_key: string
          expires_at?: string
          id?: string
          kind: string
          origin?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          prospect_id?: string | null
          user_id: string
        }
        Update: {
          chain_depth?: number
          created_at?: string
          dedupe_key?: string
          expires_at?: string
          id?: string
          kind?: string
          origin?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          prospect_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_events_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_identity_overrides: {
        Row: {
          agent_id: string
          avatar_path: string | null
          display_name: string | null
          enabled: boolean
          role_label: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          avatar_path?: string | null
          display_name?: string | null
          enabled?: boolean
          role_label?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          avatar_path?: string | null
          display_name?: string | null
          enabled?: boolean
          role_label?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_messages: {
        Row: {
          agent: string
          content: string
          created_at: string
          id: string
          identity_snapshot: Json | null
          meta: NonNullable<Json>
          mission_id: string
          org_id: string | null
          space_id: string | null
          used_knowledge: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent: string
          content: string
          created_at?: string
          id?: string
          identity_snapshot?: Json | null
          meta?: NonNullable<Json>
          mission_id: string
          org_id?: string | null
          space_id?: string | null
          used_knowledge?: string[]
          user_id: string
        }
        Update: {
          agent?: string
          content?: string
          created_at?: string
          id?: string
          identity_snapshot?: Json | null
          meta?: NonNullable<Json>
          mission_id?: string
          org_id?: string | null
          space_id?: string | null
          used_knowledge?: string[]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_messages_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_messages_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_messages_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      agent_missions: {
        Row: {
          brief_date: string | null
          chain_depth: number
          completion_unseen: boolean
          created_at: string
          goal: string
          id: string
          kind: string
          org_id: string | null
          plan: NonNullable<Json>
          playbook_id: string | null
          prospect_id: string | null
          routine_id: string | null
          space_id: string | null
          status: string
          summary: Json | null
          title: string
          updated_at: string
          user_id: string
          verify_rounds: number
        }
        ComputedFields: never
        Insert: {
          brief_date?: string | null
          chain_depth?: number
          completion_unseen?: boolean
          created_at?: string
          goal: string
          id?: string
          kind?: string
          org_id?: string | null
          plan?: NonNullable<Json>
          playbook_id?: string | null
          prospect_id?: string | null
          routine_id?: string | null
          space_id?: string | null
          status?: string
          summary?: Json | null
          title?: string
          updated_at?: string
          user_id: string
          verify_rounds?: number
        }
        Update: {
          brief_date?: string | null
          chain_depth?: number
          completion_unseen?: boolean
          created_at?: string
          goal?: string
          id?: string
          kind?: string
          org_id?: string | null
          plan?: NonNullable<Json>
          playbook_id?: string | null
          prospect_id?: string | null
          routine_id?: string | null
          space_id?: string | null
          status?: string
          summary?: Json | null
          title?: string
          updated_at?: string
          user_id?: string
          verify_rounds?: number
        }
        Relationships: [
          {
            foreignKeyName: "agent_missions_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_missions_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_missions_routine_id_fkey"
            columns: ["routine_id"]
            isOneToOne: false
            referencedRelation: "agent_routines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_missions_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      agent_notes: {
        Row: {
          agent_id: string
          body: string
          created_at: string
          id: string
          learned_from_cases: string[]
          learned_from_id: string | null
          learned_from_kind: string | null
          pinned: boolean
          source: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          body: string
          created_at?: string
          id?: string
          learned_from_cases?: string[]
          learned_from_id?: string | null
          learned_from_kind?: string | null
          pinned?: boolean
          source?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          body?: string
          created_at?: string
          id?: string
          learned_from_cases?: string[]
          learned_from_id?: string | null
          learned_from_kind?: string | null
          pinned?: boolean
          source?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_playbooks: {
        Row: {
          applies_to: NonNullable<Json>
          archived: boolean
          assigned_space_id: string | null
          banned_claims: string[]
          channel_mix: string[]
          created_at: string
          description: string
          icp: string
          id: string
          last_used_at: string | null
          name: string
          offer_angle: string
          org_id: string | null
          source_mission_id: string | null
          steps: NonNullable<Json>
          tone: string
          updated_at: string
          used_count: number
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          applies_to?: NonNullable<Json>
          archived?: boolean
          assigned_space_id?: string | null
          banned_claims?: string[]
          channel_mix?: string[]
          created_at?: string
          description?: string
          icp?: string
          id?: string
          last_used_at?: string | null
          name: string
          offer_angle?: string
          org_id?: string | null
          source_mission_id?: string | null
          steps?: NonNullable<Json>
          tone?: string
          updated_at?: string
          used_count?: number
          user_id: string
          version?: number
        }
        Update: {
          applies_to?: NonNullable<Json>
          archived?: boolean
          assigned_space_id?: string | null
          banned_claims?: string[]
          channel_mix?: string[]
          created_at?: string
          description?: string
          icp?: string
          id?: string
          last_used_at?: string | null
          name?: string
          offer_angle?: string
          org_id?: string | null
          source_mission_id?: string | null
          steps?: NonNullable<Json>
          tone?: string
          updated_at?: string
          used_count?: number
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "agent_playbooks_assigned_space_id_fkey"
            columns: ["assigned_space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_playbooks_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_routines: {
        Row: {
          agent_id: string
          consecutive_failures: number
          created_at: string
          event_kind: string | null
          id: string
          instruction: string
          last_result: string | null
          last_run_at: string | null
          max_runs_per_day: number
          name: string
          next_run_at: string | null
          org_id: string | null
          playbook_id: string | null
          schedule: NonNullable<Json>
          scope: NonNullable<Json>
          space_id: string | null
          status: string
          trigger_kind: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          consecutive_failures?: number
          created_at?: string
          event_kind?: string | null
          id?: string
          instruction: string
          last_result?: string | null
          last_run_at?: string | null
          max_runs_per_day?: number
          name: string
          next_run_at?: string | null
          org_id?: string | null
          playbook_id?: string | null
          schedule?: NonNullable<Json>
          scope?: NonNullable<Json>
          space_id?: string | null
          status?: string
          trigger_kind: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          consecutive_failures?: number
          created_at?: string
          event_kind?: string | null
          id?: string
          instruction?: string
          last_result?: string | null
          last_run_at?: string | null
          max_runs_per_day?: number
          name?: string
          next_run_at?: string | null
          org_id?: string | null
          playbook_id?: string | null
          schedule?: NonNullable<Json>
          scope?: NonNullable<Json>
          space_id?: string | null
          status?: string
          trigger_kind?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_routines_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_routines_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      agent_runner_config: {
        Row: {
          id: number
          token: string
          url: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          token?: string
          url?: string
        }
        Update: {
          id?: number
          token?: string
          url?: string
        }
        Relationships: []
      }
      agent_sources: {
        Row: {
          agent: string
          claim: string
          classification: string
          confidence: string
          created_at: string
          id: string
          mission_id: string
          snippet: string | null
          url: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent: string
          claim: string
          classification?: string
          confidence?: string
          created_at?: string
          id?: string
          mission_id: string
          snippet?: string | null
          url?: string | null
          user_id: string
        }
        Update: {
          agent?: string
          claim?: string
          classification?: string
          confidence?: string
          created_at?: string
          id?: string
          mission_id?: string
          snippet?: string | null
          url?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_sources_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_step_reservations: {
        Row: {
          agent: string
          created_at: string
          day: string
          id: string
          mission_id: string
          month: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent: string
          created_at?: string
          day: string
          id?: string
          mission_id: string
          month: string
          user_id: string
        }
        Update: {
          agent?: string
          created_at?: string
          day?: string
          id?: string
          mission_id?: string
          month?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_step_reservations_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_tasks: {
        Row: {
          agent: string
          attempts: number
          claim_expires_at: string | null
          created_at: string
          depends_on: string[]
          error: string | null
          id: string
          instruction: string
          last_error_code: string | null
          mission_id: string
          next_retry_at: string | null
          org_id: string | null
          pending_output: Json | null
          position: number
          space_id: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent: string
          attempts?: number
          claim_expires_at?: string | null
          created_at?: string
          depends_on?: string[]
          error?: string | null
          id?: string
          instruction: string
          last_error_code?: string | null
          mission_id: string
          next_retry_at?: string | null
          org_id?: string | null
          pending_output?: Json | null
          position?: number
          space_id?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agent?: string
          attempts?: number
          claim_expires_at?: string | null
          created_at?: string
          depends_on?: string[]
          error?: string | null
          id?: string
          instruction?: string
          last_error_code?: string | null
          mission_id?: string
          next_retry_at?: string | null
          org_id?: string | null
          pending_output?: Json | null
          position?: number
          space_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_tasks_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_tasks_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_tasks_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      agent_traces: {
        Row: {
          action_type: string | null
          agent: string
          attempt: number
          channel_id: string | null
          created_at: string
          decision: string
          duration_ms: number | null
          error_code: string | null
          guard_decision: string | null
          id: string
          message_id: string | null
          mission_id: string | null
          org_id: string | null
          result: string
          rule: string | null
          source_count: number
          space_id: string | null
          started_at: string
          task_id: string | null
          tokens_in: number | null
          tokens_out: number | null
          tool: string
          user_id: string
          work_task_id: string | null
        }
        ComputedFields: never
        Insert: {
          action_type?: string | null
          agent: string
          attempt?: number
          channel_id?: string | null
          created_at?: string
          decision?: string
          duration_ms?: number | null
          error_code?: string | null
          guard_decision?: string | null
          id?: string
          message_id?: string | null
          mission_id?: string | null
          org_id?: string | null
          result: string
          rule?: string | null
          source_count?: number
          space_id?: string | null
          started_at?: string
          task_id?: string | null
          tokens_in?: number | null
          tokens_out?: number | null
          tool: string
          user_id: string
          work_task_id?: string | null
        }
        Update: {
          action_type?: string | null
          agent?: string
          attempt?: number
          channel_id?: string | null
          created_at?: string
          decision?: string
          duration_ms?: number | null
          error_code?: string | null
          guard_decision?: string | null
          id?: string
          message_id?: string | null
          mission_id?: string | null
          org_id?: string | null
          result?: string
          rule?: string | null
          source_count?: number
          space_id?: string | null
          started_at?: string
          task_id?: string | null
          tokens_in?: number | null
          tokens_out?: number | null
          tool?: string
          user_id?: string
          work_task_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_traces_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_usage_events: {
        Row: {
          agent: string
          created_at: string
          id: string
          kind: string
          mission_id: string
          quantity: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent: string
          created_at?: string
          id?: string
          kind: string
          mission_id: string
          quantity?: number
          user_id: string
        }
        Update: {
          agent?: string
          created_at?: string
          id?: string
          kind?: string
          mission_id?: string
          quantity?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_usage_events_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_worker_leases: {
        Row: {
          expires_at: string
          key: string
          token: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          key: string
          token: string
        }
        Update: {
          expires_at?: string
          key?: string
          token?: string
        }
        Relationships: []
      }
      analyses: {
        Row: {
          analysis_json: NonNullable<Json>
          business_summary: string | null
          created_at: string
          executive_summary: string | null
          id: string
          model: string | null
          org_id: string | null
          prospect_id: string
          space_id: string | null
          used_knowledge: string[]
          user_id: string
          website_fetched: boolean
        }
        ComputedFields: never
        Insert: {
          analysis_json: NonNullable<Json>
          business_summary?: string | null
          created_at?: string
          executive_summary?: string | null
          id?: string
          model?: string | null
          org_id?: string | null
          prospect_id: string
          space_id?: string | null
          used_knowledge?: string[]
          user_id: string
          website_fetched?: boolean
        }
        Update: {
          analysis_json?: NonNullable<Json>
          business_summary?: string | null
          created_at?: string
          executive_summary?: string | null
          id?: string
          model?: string | null
          org_id?: string | null
          prospect_id?: string
          space_id?: string | null
          used_knowledge?: string[]
          user_id?: string
          website_fetched?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "analyses_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "analyses_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "analyses_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      business_facts: {
        Row: {
          checked_at: string
          confirmed_at: string | null
          created_at: string
          created_by: string | null
          forgotten_at: string | null
          id: string
          label: string
          org_id: string | null
          published_from: string | null
          quote: string | null
          reviewed_by: string | null
          revision: number
          section: string
          source_id: string | null
          source_kind: string
          source_ref: string | null
          space_id: string | null
          status: string
          supersedes_id: string | null
          updated_at: string
          user_id: string | null
          value: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          confirmed_at?: string | null
          created_at?: string
          created_by?: string | null
          forgotten_at?: string | null
          id?: string
          label: string
          org_id?: string | null
          published_from?: string | null
          quote?: string | null
          reviewed_by?: string | null
          revision?: number
          section: string
          source_id?: string | null
          source_kind?: string
          source_ref?: string | null
          space_id?: string | null
          status?: string
          supersedes_id?: string | null
          updated_at?: string
          user_id?: string | null
          value: string
          workspace_id?: string | null
        }
        Update: {
          checked_at?: string
          confirmed_at?: string | null
          created_at?: string
          created_by?: string | null
          forgotten_at?: string | null
          id?: string
          label?: string
          org_id?: string | null
          published_from?: string | null
          quote?: string | null
          reviewed_by?: string | null
          revision?: number
          section?: string
          source_id?: string | null
          source_kind?: string
          source_ref?: string | null
          space_id?: string | null
          status?: string
          supersedes_id?: string | null
          updated_at?: string
          user_id?: string | null
          value?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_facts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_facts_published_from_fkey"
            columns: ["published_from"]
            isOneToOne: false
            referencedRelation: "business_facts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_facts_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "knowledge_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_facts_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_facts_supersedes_id_fkey"
            columns: ["supersedes_id"]
            isOneToOne: false
            referencedRelation: "business_facts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_facts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "client_workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_callbacks: {
        Row: {
          confirmed: boolean
          consumed_at: string | null
          expires_at: string
          id: string
          link_id: string
          operation: string
          signature: string
          target_id: string | null
          target_kind: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          confirmed?: boolean
          consumed_at?: string | null
          expires_at?: string
          id: string
          link_id: string
          operation: string
          signature: string
          target_id?: string | null
          target_kind: string
          user_id: string
          version?: number
        }
        Update: {
          confirmed?: boolean
          consumed_at?: string | null
          expires_at?: string
          id?: string
          link_id?: string
          operation?: string
          signature?: string
          target_id?: string | null
          target_kind?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "channel_callbacks_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "channel_links"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_link_codes: {
        Row: {
          code_hash: string
          consumed_at: string | null
          expires_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          consumed_at?: string | null
          expires_at?: string
          user_id: string
        }
        Update: {
          code_hash?: string
          consumed_at?: string | null
          expires_at?: string
          user_id?: string
        }
        Relationships: []
      }
      channel_links: {
        Row: {
          channel: string
          external_chat_id: string
          id: string
          last_seen_at: string | null
          linked_at: string
          mission_id: string | null
          muted: boolean
          notifications: NonNullable<Json>
          quiet_hours: NonNullable<Json>
          revoked_at: string | null
          user_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          channel?: string
          external_chat_id: string
          id?: string
          last_seen_at?: string | null
          linked_at?: string
          mission_id?: string | null
          muted?: boolean
          notifications?: NonNullable<Json>
          quiet_hours?: NonNullable<Json>
          revoked_at?: string | null
          user_id: string
          username?: string | null
        }
        Update: {
          channel?: string
          external_chat_id?: string
          id?: string
          last_seen_at?: string | null
          linked_at?: string
          mission_id?: string | null
          muted?: boolean
          notifications?: NonNullable<Json>
          quiet_hours?: NonNullable<Json>
          revoked_at?: string | null
          user_id?: string
          username?: string | null
        }
        Relationships: []
      }
      channel_members: {
        Row: {
          channel_id: string
          joined_at: string
          last_read_at: string | null
          notify: string
          org_id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          joined_at?: string
          last_read_at?: string | null
          notify?: string
          org_id: string
          role?: string
          user_id: string
        }
        Update: {
          channel_id?: string
          joined_at?: string
          last_read_at?: string | null
          notify?: string
          org_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_members_channel_id_org_id_fkey"
            columns: ["channel_id", "org_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "channel_members_org_id_user_id_fkey"
            columns: ["org_id", "user_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["org_id", "user_id"]
          },
        ]
      }
      channel_notifications: {
        Row: {
          claim_until: string | null
          created_at: string
          dedupe_key: string
          delivered_at: string | null
          id: string
          kind: string
          link_id: string
          target_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claim_until?: string | null
          created_at?: string
          dedupe_key: string
          delivered_at?: string | null
          id?: string
          kind: string
          link_id: string
          target_id?: string | null
          user_id: string
        }
        Update: {
          claim_until?: string | null
          created_at?: string
          dedupe_key?: string
          delivered_at?: string | null
          id?: string
          kind?: string
          link_id?: string
          target_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_notifications_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "channel_links"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_pins: {
        Row: {
          channel_id: string
          created_at: string
          message_id: string
          pinned_by: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          created_at?: string
          message_id: string
          pinned_by: string
        }
        Update: {
          channel_id?: string
          created_at?: string
          message_id?: string
          pinned_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_pins_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_pins_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      channels: {
        Row: {
          archived_at: string | null
          created_at: string
          created_by: string
          dm_key: string | null
          id: string
          kind: string
          name: string
          org_id: string
          space_id: string | null
          topic: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          created_at?: string
          created_by: string
          dm_key?: string | null
          id?: string
          kind: string
          name: string
          org_id: string
          space_id?: string | null
          topic?: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          created_by?: string
          dm_key?: string | null
          id?: string
          kind?: string
          name?: string
          org_id?: string
          space_id?: string | null
          topic?: string
        }
        Relationships: [
          {
            foreignKeyName: "channels_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channels_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_presence: {
        Row: {
          channel_id: string
          online_until: string
          typing_until: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          online_until?: string
          typing_until?: string
          user_id: string
        }
        Update: {
          channel_id?: string
          online_until?: string
          typing_until?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_presence_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_uploads: {
        Row: {
          attached_at: string | null
          channel_id: string
          expires_at: string
          mime: string
          name: string
          org_id: string
          path: string
          size: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attached_at?: string | null
          channel_id: string
          expires_at?: string
          mime: string
          name: string
          org_id: string
          path: string
          size: number
          user_id: string
        }
        Update: {
          attached_at?: string | null
          channel_id?: string
          expires_at?: string
          mime?: string
          name?: string
          org_id?: string
          path?: string
          size?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_uploads_channel_id_org_id_fkey"
            columns: ["channel_id", "org_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id", "org_id"]
          },
        ]
      }
      client_allowances: {
        Row: {
          alert_at_pct: number
          kind: string
          monthly_limit: number | null
          org_id: string
          space_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          alert_at_pct?: number
          kind: string
          monthly_limit?: number | null
          org_id: string
          space_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          alert_at_pct?: number
          kind?: string
          monthly_limit?: number | null
          org_id?: string
          space_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_allowances_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_allowances_org_id_space_id_fkey"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "client_allowances_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_approval_settings: {
        Row: {
          manager_review_for: string[]
          org_id: string
          space_id: string
          updated_at: string
          updated_by: string
        }
        ComputedFields: never
        Insert: {
          manager_review_for?: string[]
          org_id: string
          space_id: string
          updated_at?: string
          updated_by: string
        }
        Update: {
          manager_review_for?: string[]
          org_id?: string
          space_id?: string
          updated_at?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_approval_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_approval_settings_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: true
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_guardrail_audit: {
        Row: {
          actor_id: string
          changed_fields: string[]
          created_at: string
          id: number
          org_id: string
          space_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          changed_fields: string[]
          created_at?: string
          id?: never
          org_id: string
          space_id: string
        }
        Update: {
          actor_id?: string
          changed_fields?: string[]
          created_at?: string
          id?: never
          org_id?: string
          space_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_guardrail_audit_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_guardrail_audit_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_guardrails: {
        Row: {
          autonomy: NonNullable<Json>
          daily_credit_budget: number | null
          daily_send_cap: number | null
          kill_switch: boolean
          org_id: string
          space_id: string
          updated_at: string
          updated_by: string
        }
        ComputedFields: never
        Insert: {
          autonomy?: NonNullable<Json>
          daily_credit_budget?: number | null
          daily_send_cap?: number | null
          kill_switch?: boolean
          org_id: string
          space_id: string
          updated_at?: string
          updated_by: string
        }
        Update: {
          autonomy?: NonNullable<Json>
          daily_credit_budget?: number | null
          daily_send_cap?: number | null
          kill_switch?: boolean
          org_id?: string
          space_id?: string
          updated_at?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_guardrails_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_guardrails_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: true
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_report_schedules: {
        Row: {
          cadence: string
          created_by: string
          id: string
          next_due_at: string
          org_id: string
          space_id: string
          timezone: string
        }
        ComputedFields: never
        Insert: {
          cadence: string
          created_by: string
          id?: string
          next_due_at?: string
          org_id: string
          space_id: string
          timezone?: string
        }
        Update: {
          cadence?: string
          created_by?: string
          id?: string
          next_due_at?: string
          org_id?: string
          space_id?: string
          timezone?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_report_schedules_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_report_schedules_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: true
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_reports: {
        Row: {
          body_hash: string | null
          created_at: string
          created_by: string
          id: string
          manager_decided_at: string | null
          manager_decision_by: string | null
          manager_required: boolean
          notice_task_id: string | null
          org_id: string
          period_end: string
          period_kind: string
          period_start: string
          schedule_key: string | null
          shared_at: string | null
          snapshot: NonNullable<Json>
          space_id: string
        }
        ComputedFields: never
        Insert: {
          body_hash?: string | null
          created_at?: string
          created_by: string
          id?: string
          manager_decided_at?: string | null
          manager_decision_by?: string | null
          manager_required?: boolean
          notice_task_id?: string | null
          org_id: string
          period_end: string
          period_kind: string
          period_start: string
          schedule_key?: string | null
          shared_at?: string | null
          snapshot: NonNullable<Json>
          space_id: string
        }
        Update: {
          body_hash?: string | null
          created_at?: string
          created_by?: string
          id?: string
          manager_decided_at?: string | null
          manager_decision_by?: string | null
          manager_required?: boolean
          notice_task_id?: string | null
          org_id?: string
          period_end?: string
          period_kind?: string
          period_start?: string
          schedule_key?: string | null
          shared_at?: string | null
          snapshot?: NonNullable<Json>
          space_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_reports_notice_task_id_fkey"
            columns: ["notice_task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_reports_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_reports_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_retainers: {
        Row: {
          currency: string | null
          monthly_retainer: number | null
          org_id: string
          space_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          currency?: string | null
          monthly_retainer?: number | null
          org_id: string
          space_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          currency?: string | null
          monthly_retainer?: number | null
          org_id?: string
          space_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_retainers_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_retainers_org_id_space_id_fkey"
            columns: ["org_id", "space_id"]
            isOneToOne: true
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "client_retainers_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_service_targets: {
        Row: {
          org_id: string
          reply_within_hours: number
          report_cadence: string
          space_id: string
          updated_at: string
          updated_by: string
        }
        ComputedFields: never
        Insert: {
          org_id: string
          reply_within_hours?: number
          report_cadence?: string
          space_id: string
          updated_at?: string
          updated_by: string
        }
        Update: {
          org_id?: string
          reply_within_hours?: number
          report_cadence?: string
          space_id?: string
          updated_at?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_service_targets_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_service_targets_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: true
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_share_items: {
        Row: {
          body_hash: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision: string
          decision_comment: string | null
          id: string
          org_id: string
          request_id: string
          sender_identity_id: string | null
          snapshot: NonNullable<Json>
          source_id: string
          space_id: string
        }
        ComputedFields: never
        Insert: {
          body_hash?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision?: string
          decision_comment?: string | null
          id?: string
          org_id: string
          request_id: string
          sender_identity_id?: string | null
          snapshot: NonNullable<Json>
          source_id: string
          space_id: string
        }
        Update: {
          body_hash?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision?: string
          decision_comment?: string | null
          id?: string
          org_id?: string
          request_id?: string
          sender_identity_id?: string | null
          snapshot?: NonNullable<Json>
          source_id?: string
          space_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_share_items_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_share_items_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "client_share_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_share_items_sender_identity_id_fkey"
            columns: ["sender_identity_id"]
            isOneToOne: false
            referencedRelation: "sender_identities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_share_items_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_share_requests: {
        Row: {
          created_at: string
          created_by: string
          id: string
          kind: string
          manager_decided_at: string | null
          manager_decision_by: string | null
          manager_required: boolean
          org_id: string
          review_task_id: string | null
          shared_at: string | null
          space_id: string
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          kind: string
          manager_decided_at?: string | null
          manager_decision_by?: string | null
          manager_required?: boolean
          org_id: string
          review_task_id?: string | null
          shared_at?: string | null
          space_id: string
          status?: string
          title: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          kind?: string
          manager_decided_at?: string | null
          manager_decision_by?: string | null
          manager_required?: boolean
          org_id?: string
          review_task_id?: string | null
          shared_at?: string | null
          space_id?: string
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_share_requests_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_share_requests_review_task_id_fkey"
            columns: ["review_task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_share_requests_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_workspaces: {
        Row: {
          color: string
          created_at: string
          description: string | null
          id: string
          moved_at: string | null
          moved_org_id: string | null
          moved_space_id: string | null
          name: string
          score_weights: Json | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          description?: string | null
          id?: string
          moved_at?: string | null
          moved_org_id?: string | null
          moved_space_id?: string | null
          name: string
          score_weights?: Json | null
          updated_at?: string
          user_id: string
        }
        Update: {
          color?: string
          created_at?: string
          description?: string | null
          id?: string
          moved_at?: string | null
          moved_org_id?: string | null
          moved_space_id?: string | null
          name?: string
          score_weights?: Json | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      contact_messages: {
        Row: {
          company: string | null
          created_at: string
          email: string
          id: string
          message: string
          name: string
          topic: string
        }
        ComputedFields: never
        Insert: {
          company?: string | null
          created_at?: string
          email: string
          id?: string
          message: string
          name: string
          topic?: string
        }
        Update: {
          company?: string | null
          created_at?: string
          email?: string
          id?: string
          message?: string
          name?: string
          topic?: string
        }
        Relationships: []
      }
      contacts: {
        Row: {
          created_at: string
          email: string | null
          full_name: string
          id: string
          is_primary: boolean
          lead_id: string | null
          linkedin_url: string | null
          org_id: string | null
          phone: string | null
          prospect_id: string
          source: string
          space_id: string | null
          title: string | null
          updated_at: string
          user_id: string
          verification: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          full_name: string
          id?: string
          is_primary?: boolean
          lead_id?: string | null
          linkedin_url?: string | null
          org_id?: string | null
          phone?: string | null
          prospect_id: string
          source?: string
          space_id?: string | null
          title?: string | null
          updated_at?: string
          user_id: string
          verification?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          is_primary?: boolean
          lead_id?: string | null
          linkedin_url?: string | null
          org_id?: string | null
          phone?: string | null
          prospect_id?: string
          source?: string
          space_id?: string | null
          title?: string | null
          updated_at?: string
          user_id?: string
          verification?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contacts_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      custom_agents: {
        Row: {
          avatar_path: string | null
          base_agent: string
          color: string
          created_at: string
          enabled: boolean
          id: string
          job: string
          name: string
          role: string
          slug: string
          tools: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avatar_path?: string | null
          base_agent: string
          color: string
          created_at?: string
          enabled?: boolean
          id?: string
          job?: string
          name: string
          role: string
          slug: string
          tools?: NonNullable<Json>
          user_id: string
        }
        Update: {
          avatar_path?: string | null
          base_agent?: string
          color?: string
          created_at?: string
          enabled?: boolean
          id?: string
          job?: string
          name?: string
          role?: string
          slug?: string
          tools?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      daily_briefs: {
        Row: {
          brief_date: string
          created_at: string
          items: NonNullable<Json>
          timezone: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brief_date: string
          created_at?: string
          items?: NonNullable<Json>
          timezone: string
          user_id: string
        }
        Update: {
          brief_date?: string
          created_at?: string
          items?: NonNullable<Json>
          timezone?: string
          user_id?: string
        }
        Relationships: []
      }
      deals: {
        Row: {
          created_at: string
          currency: string
          expected_close: string | null
          id: string
          org_id: string | null
          outcome: string
          outcome_reason: string | null
          prospect_id: string
          space_id: string | null
          title: string
          updated_at: string
          user_id: string
          value: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency?: string
          expected_close?: string | null
          id?: string
          org_id?: string | null
          outcome?: string
          outcome_reason?: string | null
          prospect_id: string
          space_id?: string | null
          title: string
          updated_at?: string
          user_id: string
          value?: number | null
        }
        Update: {
          created_at?: string
          currency?: string
          expected_close?: string | null
          id?: string
          org_id?: string | null
          outcome?: string
          outcome_reason?: string | null
          prospect_id?: string
          space_id?: string | null
          title?: string
          updated_at?: string
          user_id?: string
          value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "deals_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      desk_alerts: {
        Row: {
          alert_key: string
          dismissed: boolean
          first_seen_at: string
          kind: string
          last_shown_at: string
          org_id: string | null
          prospect_id: string | null
          snoozed_until: string | null
          space_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alert_key: string
          dismissed?: boolean
          first_seen_at?: string
          kind: string
          last_shown_at?: string
          org_id?: string | null
          prospect_id?: string | null
          snoozed_until?: string | null
          space_id?: string | null
          user_id: string
        }
        Update: {
          alert_key?: string
          dismissed?: boolean
          first_seen_at?: string
          kind?: string
          last_shown_at?: string
          org_id?: string | null
          prospect_id?: string | null
          snoozed_until?: string | null
          space_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "desk_alerts_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "desk_alerts_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      desk_settings: {
        Row: {
          agents_paused: boolean
          ai_block_code: string | null
          ai_block_reason: string | null
          autonomy: NonNullable<Json>
          brief_time: string
          daily_ai_cap: number | null
          daily_check_budget: number
          learning_off: NonNullable<Json>
          monthly_ai_cap: number | null
          monthly_check_budget: number
          paused: boolean
          quiet_days: number
          timezone: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agents_paused?: boolean
          ai_block_code?: string | null
          ai_block_reason?: string | null
          autonomy?: NonNullable<Json>
          brief_time?: string
          daily_ai_cap?: number | null
          daily_check_budget?: number
          learning_off?: NonNullable<Json>
          monthly_ai_cap?: number | null
          monthly_check_budget?: number
          paused?: boolean
          quiet_days?: number
          timezone?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agents_paused?: boolean
          ai_block_code?: string | null
          ai_block_reason?: string | null
          autonomy?: NonNullable<Json>
          brief_time?: string
          daily_ai_cap?: number | null
          daily_check_budget?: number
          learning_off?: NonNullable<Json>
          monthly_ai_cap?: number | null
          monthly_check_budget?: number
          paused?: boolean
          quiet_days?: number
          timezone?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      doc_activity: {
        Row: {
          actor_id: string | null
          created_at: string
          doc_id: string
          id: string
          kind: string
          org_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          doc_id: string
          id?: string
          kind: string
          org_id: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          doc_id?: string
          id?: string
          kind?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "doc_activity_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "space_docs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "doc_activity_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      doc_links: {
        Row: {
          created_at: string
          doc_id: string
          id: string
          org_id: string
          target_doc_id: string | null
          task_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          doc_id: string
          id?: string
          org_id: string
          target_doc_id?: string | null
          task_id?: string | null
        }
        Update: {
          created_at?: string
          doc_id?: string
          id?: string
          org_id?: string
          target_doc_id?: string | null
          task_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "doc_links_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "space_docs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "doc_links_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "doc_links_target_doc_id_fkey"
            columns: ["target_doc_id"]
            isOneToOne: false
            referencedRelation: "space_docs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "doc_links_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      doc_templates: {
        Row: {
          archived_at: string | null
          body_json: NonNullable<Json>
          created_at: string
          created_by: string | null
          id: string
          name: string
          org_id: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          body_json: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          org_id?: string | null
        }
        Update: {
          archived_at?: string | null
          body_json?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          org_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "doc_templates_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      doc_uploads: {
        Row: {
          attached_at: string | null
          doc_id: string
          expires_at: string
          mime: string
          name: string
          org_id: string
          path: string
          size: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attached_at?: string | null
          doc_id: string
          expires_at?: string
          mime: string
          name: string
          org_id: string
          path: string
          size: number
          user_id: string
        }
        Update: {
          attached_at?: string | null
          doc_id?: string
          expires_at?: string
          mime?: string
          name?: string
          org_id?: string
          path?: string
          size?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "doc_uploads_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "space_docs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "doc_uploads_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      doc_versions: {
        Row: {
          author_id: string
          body_json: NonNullable<Json>
          client_visible: boolean
          created_at: string
          doc_id: string
          id: string
          image_paths: string[]
          org_id: string
          title: string
          version: number
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body_json: NonNullable<Json>
          client_visible?: boolean
          created_at?: string
          doc_id: string
          id?: string
          image_paths?: string[]
          org_id: string
          title: string
          version: number
        }
        Update: {
          author_id?: string
          body_json?: NonNullable<Json>
          client_visible?: boolean
          created_at?: string
          doc_id?: string
          id?: string
          image_paths?: string[]
          org_id?: string
          title?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "doc_versions_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "space_docs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "doc_versions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      entitlement_overrides: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          reason: string
          tier: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          reason: string
          tier: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          reason?: string
          tier?: string
          user_id?: string
        }
        Relationships: []
      }
      hubspot_connections: {
        Row: {
          connected_by: string | null
          created_at: string
          last_scheduled_at: string | null
          lease_expires_at: string | null
          org_id: string
          portal_id: string | null
          portal_label: string | null
          space_id: string
          status: string
          sync_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          connected_by?: string | null
          created_at?: string
          last_scheduled_at?: string | null
          lease_expires_at?: string | null
          org_id: string
          portal_id?: string | null
          portal_label?: string | null
          space_id: string
          status?: string
          sync_enabled?: boolean
          updated_at?: string
        }
        Update: {
          connected_by?: string | null
          created_at?: string
          last_scheduled_at?: string | null
          lease_expires_at?: string | null
          org_id?: string
          portal_id?: string | null
          portal_label?: string | null
          space_id?: string
          status?: string
          sync_enabled?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hubspot_connections_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hubspot_connections_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: true
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      hubspot_credentials: {
        Row: {
          access_token: string
          expires_at: string
          org_id: string
          refresh_token: string
          space_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_token: string
          expires_at: string
          org_id: string
          refresh_token: string
          space_id: string
          updated_at?: string
        }
        Update: {
          access_token?: string
          expires_at?: string
          org_id?: string
          refresh_token?: string
          space_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hubspot_credentials_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hubspot_credentials_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: true
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      hubspot_external_ids: {
        Row: {
          entity_kind: string
          external_id: string
          local_id: string
          org_id: string
          payload_hash: string
          space_id: string
          synced_at: string
        }
        ComputedFields: never
        Insert: {
          entity_kind: string
          external_id: string
          local_id: string
          org_id: string
          payload_hash: string
          space_id: string
          synced_at?: string
        }
        Update: {
          entity_kind?: string
          external_id?: string
          local_id?: string
          org_id?: string
          payload_hash?: string
          space_id?: string
          synced_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hubspot_external_ids_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hubspot_external_ids_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      hubspot_oauth_states: {
        Row: {
          created_at: string
          expires_at: string
          org_id: string
          space_id: string
          state_hash: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          org_id: string
          space_id: string
          state_hash: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          org_id?: string
          space_id?: string
          state_hash?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hubspot_oauth_states_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hubspot_oauth_states_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      hubspot_sync_logs: {
        Row: {
          company_count: number
          contact_count: number
          created_at: string
          deal_count: number
          error_count: number
          errors: string[]
          finished_at: string | null
          id: string
          org_id: string
          space_id: string
          status: string
          trigger_kind: string
        }
        ComputedFields: never
        Insert: {
          company_count?: number
          contact_count?: number
          created_at?: string
          deal_count?: number
          error_count?: number
          errors?: string[]
          finished_at?: string | null
          id?: string
          org_id: string
          space_id: string
          status?: string
          trigger_kind: string
        }
        Update: {
          company_count?: number
          contact_count?: number
          created_at?: string
          deal_count?: number
          error_count?: number
          errors?: string[]
          finished_at?: string | null
          id?: string
          org_id?: string
          space_id?: string
          status?: string
          trigger_kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "hubspot_sync_logs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hubspot_sync_logs_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      hubspot_sync_mappings: {
        Row: {
          hubspot_stage: string
          org_id: string
          outcome: string
          space_id: string
          updated_at: string
          updated_by: string
        }
        ComputedFields: never
        Insert: {
          hubspot_stage: string
          org_id: string
          outcome: string
          space_id: string
          updated_at?: string
          updated_by: string
        }
        Update: {
          hubspot_stage?: string
          org_id?: string
          outcome?: string
          space_id?: string
          updated_at?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "hubspot_sync_mappings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hubspot_sync_mappings_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      import_runs: {
        Row: {
          created: number
          created_at: string
          errors: NonNullable<Json>
          file_hash: string
          id: string
          org_id: string | null
          skipped: number
          space_id: string | null
          total: number
          updated: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created?: number
          created_at?: string
          errors?: NonNullable<Json>
          file_hash: string
          id?: string
          org_id?: string | null
          skipped?: number
          space_id?: string | null
          total?: number
          updated?: number
          user_id: string
        }
        Update: {
          created?: number
          created_at?: string
          errors?: NonNullable<Json>
          file_hash?: string
          id?: string
          org_id?: string | null
          skipped?: number
          space_id?: string | null
          total?: number
          updated?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "import_runs_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "import_runs_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      invites: {
        Row: {
          accepted_at: string | null
          created_at: string
          created_by: string
          email: string
          expires_at: string
          id: string
          org_id: string
          revoked_at: string | null
          role: string
          space_ids: string[]
          token: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          created_by: string
          email: string
          expires_at?: string
          id?: string
          org_id: string
          revoked_at?: string | null
          role: string
          space_ids: string[]
          token: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          created_by?: string
          email?: string
          expires_at?: string
          id?: string
          org_id?: string
          revoked_at?: string | null
          role?: string
          space_ids?: string[]
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "invites_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_chunks: {
        Row: {
          created_at: string
          id: string
          org_id: string | null
          position: number
          source_id: string
          space_id: string | null
          text: string
          tsv: unknown
          user_id: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          org_id?: string | null
          position: number
          source_id: string
          space_id?: string | null
          text: string
          tsv?: never
          user_id?: string | null
          workspace_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string | null
          position?: number
          source_id?: string
          space_id?: string | null
          text?: string
          tsv?: never
          user_id?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_chunks_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_chunks_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "knowledge_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_chunks_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_chunks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "client_workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_sources: {
        Row: {
          bytes: number
          chars: number
          chunk_count: number
          created_at: string
          created_by: string | null
          deleted_at: string | null
          error: string | null
          file_path: string | null
          id: string
          kind: string
          mime: string | null
          org_id: string | null
          pending: Json | null
          published_from: string | null
          reviewed_by: string | null
          space_id: string | null
          status: string
          suggestion_count: number
          title: string
          updated_at: string
          url: string | null
          user_id: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          bytes?: number
          chars?: number
          chunk_count?: number
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          error?: string | null
          file_path?: string | null
          id?: string
          kind: string
          mime?: string | null
          org_id?: string | null
          pending?: Json | null
          published_from?: string | null
          reviewed_by?: string | null
          space_id?: string | null
          status?: string
          suggestion_count?: number
          title: string
          updated_at?: string
          url?: string | null
          user_id?: string | null
          workspace_id?: string | null
        }
        Update: {
          bytes?: number
          chars?: number
          chunk_count?: number
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          error?: string | null
          file_path?: string | null
          id?: string
          kind?: string
          mime?: string | null
          org_id?: string | null
          pending?: Json | null
          published_from?: string | null
          reviewed_by?: string | null
          space_id?: string | null
          status?: string
          suggestion_count?: number
          title?: string
          updated_at?: string
          url?: string | null
          user_id?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_sources_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_sources_published_from_fkey"
            columns: ["published_from"]
            isOneToOne: false
            referencedRelation: "knowledge_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_sources_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_sources_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "client_workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_uses: {
        Row: {
          citation: string
          created_at: string
          id: string
          output_id: string | null
          output_kind: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          citation: string
          created_at?: string
          id?: string
          output_id?: string | null
          output_kind: string
          user_id: string
        }
        Update: {
          citation?: string
          created_at?: string
          id?: string
          output_id?: string | null
          output_kind?: string
          user_id?: string
        }
        Relationships: []
      }
      lead_chat_messages: {
        Row: {
          chat_id: string
          content: string
          created_at: string
          filters: Json | null
          id: string
          role: string
          used_knowledge: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chat_id: string
          content: string
          created_at?: string
          filters?: Json | null
          id?: string
          role: string
          used_knowledge?: string[]
          user_id: string
        }
        Update: {
          chat_id?: string
          content?: string
          created_at?: string
          filters?: Json | null
          id?: string
          role?: string
          used_knowledge?: string[]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_chat_messages_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "lead_chats"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_chats: {
        Row: {
          created_at: string
          id: string
          org_id: string | null
          space_id: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          org_id?: string | null
          space_id?: string | null
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string | null
          space_id?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_chats_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_chats_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      lead_search_jobs: {
        Row: {
          attempts: number
          chat_id: string
          claim_expires_at: string | null
          created_at: string
          error_code: string | null
          finished_at: string | null
          found: number
          id: string
          idempotency_key: string
          message: string
          next_attempt_at: string | null
          org_id: string | null
          source: string | null
          space_id: string | null
          stage: string
          started_at: string | null
          status: string
          timings: NonNullable<Json>
          updated_at: string
          user_id: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          chat_id: string
          claim_expires_at?: string | null
          created_at?: string
          error_code?: string | null
          finished_at?: string | null
          found?: number
          id?: string
          idempotency_key: string
          message: string
          next_attempt_at?: string | null
          org_id?: string | null
          source?: string | null
          space_id?: string | null
          stage?: string
          started_at?: string | null
          status?: string
          timings?: NonNullable<Json>
          updated_at?: string
          user_id: string
          workspace_id?: string | null
        }
        Update: {
          attempts?: number
          chat_id?: string
          claim_expires_at?: string | null
          created_at?: string
          error_code?: string | null
          finished_at?: string | null
          found?: number
          id?: string
          idempotency_key?: string
          message?: string
          next_attempt_at?: string | null
          org_id?: string | null
          source?: string | null
          space_id?: string | null
          stage?: string
          started_at?: string | null
          status?: string
          timings?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_search_jobs_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "lead_chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_search_jobs_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_search_jobs_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "lead_search_jobs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "client_workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          apollo_person_id: string
          candidate_status: string
          chat_id: string | null
          city: string | null
          company_domain: string | null
          company_key: string | null
          company_name: string | null
          company_website: string | null
          contact_confidence: string | null
          contact_source_url: string | null
          country: string | null
          created_at: string
          email: string | null
          email_status: string | null
          employee_count: number | null
          enrich_later: boolean
          first_name: string | null
          id: string
          industry: string | null
          last_checked_at: string | null
          last_name: string | null
          linkedin_url: string | null
          match_reason: string | null
          message_id: string | null
          org_id: string | null
          phone: string | null
          prospect_id: string | null
          provenance: NonNullable<Json>
          revealed: boolean
          source: string
          space_id: string | null
          title: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          apollo_person_id: string
          candidate_status?: string
          chat_id?: string | null
          city?: string | null
          company_domain?: string | null
          company_key?: string | null
          company_name?: string | null
          company_website?: string | null
          contact_confidence?: string | null
          contact_source_url?: string | null
          country?: string | null
          created_at?: string
          email?: string | null
          email_status?: string | null
          employee_count?: number | null
          enrich_later?: boolean
          first_name?: string | null
          id?: string
          industry?: string | null
          last_checked_at?: string | null
          last_name?: string | null
          linkedin_url?: string | null
          match_reason?: string | null
          message_id?: string | null
          org_id?: string | null
          phone?: string | null
          prospect_id?: string | null
          provenance?: NonNullable<Json>
          revealed?: boolean
          source?: string
          space_id?: string | null
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          apollo_person_id?: string
          candidate_status?: string
          chat_id?: string | null
          city?: string | null
          company_domain?: string | null
          company_key?: string | null
          company_name?: string | null
          company_website?: string | null
          contact_confidence?: string | null
          contact_source_url?: string | null
          country?: string | null
          created_at?: string
          email?: string | null
          email_status?: string | null
          employee_count?: number | null
          enrich_later?: boolean
          first_name?: string | null
          id?: string
          industry?: string | null
          last_checked_at?: string | null
          last_name?: string | null
          linkedin_url?: string | null
          match_reason?: string | null
          message_id?: string | null
          org_id?: string | null
          phone?: string | null
          prospect_id?: string | null
          provenance?: NonNullable<Json>
          revealed?: boolean
          source?: string
          space_id?: string | null
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "leads_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "lead_chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "lead_chat_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      link_preview_cache: {
        Row: {
          description: string | null
          fetched_at: string
          image_url: string | null
          ok: boolean
          site_name: string | null
          title: string | null
          url: string
          url_hash: string
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          fetched_at?: string
          image_url?: string | null
          ok: boolean
          site_name?: string | null
          title?: string | null
          url: string
          url_hash: string
        }
        Update: {
          description?: string | null
          fetched_at?: string
          image_url?: string | null
          ok?: boolean
          site_name?: string | null
          title?: string | null
          url?: string
          url_hash?: string
        }
        Relationships: []
      }
      members: {
        Row: {
          created_at: string
          credit_limit_month: number | null
          email: string
          org_id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credit_limit_month?: number | null
          email: string
          org_id: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          credit_limit_month?: number | null
          email?: string
          org_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "members_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      message_files: {
        Row: {
          channel_id: string
          created_at: string
          id: string
          message_id: string
          mime: string
          name: string
          org_id: string
          path: string
          size: number
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          created_at?: string
          id?: string
          message_id: string
          mime: string
          name: string
          org_id: string
          path: string
          size: number
        }
        Update: {
          channel_id?: string
          created_at?: string
          id?: string
          message_id?: string
          mime?: string
          name?: string
          org_id?: string
          path?: string
          size?: number
        }
        Relationships: [
          {
            foreignKeyName: "message_files_channel_id_org_id_fkey"
            columns: ["channel_id", "org_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "message_files_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reactions: {
        Row: {
          created_at: string
          emoji: string
          message_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          message_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          message_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      message_task_links: {
        Row: {
          message_id: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          message_id: string
          task_id: string
        }
        Update: {
          message_id?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_task_links_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_task_links_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          agent_id: string | null
          author_id: string | null
          author_kind: string
          body: string
          card: Json | null
          channel_id: string
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          link_previews: NonNullable<Json>
          mentions: string[]
          org_id: string
          parent_id: string | null
          previews_removed: boolean
          used_knowledge: string[]
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          author_id?: string | null
          author_kind?: string
          body: string
          card?: Json | null
          channel_id: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          link_previews?: NonNullable<Json>
          mentions?: string[]
          org_id: string
          parent_id?: string | null
          previews_removed?: boolean
          used_knowledge?: string[]
        }
        Update: {
          agent_id?: string | null
          author_id?: string | null
          author_kind?: string
          body?: string
          card?: Json | null
          channel_id?: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          link_previews?: NonNullable<Json>
          mentions?: string[]
          org_id?: string
          parent_id?: string | null
          previews_removed?: boolean
          used_knowledge?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "messages_channel_id_org_id_fkey"
            columns: ["channel_id", "org_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "messages_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_settings: {
        Row: {
          daily_brief: boolean
          email_digest: boolean
          muted_kinds: string[]
          quiet_end: number | null
          quiet_start: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          daily_brief?: boolean
          email_digest?: boolean
          muted_kinds?: string[]
          quiet_end?: number | null
          quiet_start?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          daily_brief?: boolean
          email_digest?: boolean
          muted_kinds?: string[]
          quiet_end?: number | null
          quiet_start?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          actor_id: string | null
          archived_at: string | null
          created_at: string
          dedupe_key: string
          id: string
          kind: string
          org_id: string
          read_at: string | null
          space_id: string | null
          subject_id: string
          subject_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          archived_at?: string | null
          created_at?: string
          dedupe_key: string
          id?: string
          kind: string
          org_id: string
          read_at?: string | null
          space_id?: string | null
          subject_id: string
          subject_type: string
          user_id: string
        }
        Update: {
          actor_id?: string | null
          archived_at?: string | null
          created_at?: string
          dedupe_key?: string
          id?: string
          kind?: string
          org_id?: string
          read_at?: string | null
          space_id?: string | null
          subject_id?: string
          subject_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_org_id_user_id_fkey"
            columns: ["org_id", "user_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["org_id", "user_id"]
          },
          {
            foreignKeyName: "notifications_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      offers: {
        Row: {
          copied_from: string | null
          created_at: string
          fields: NonNullable<Json>
          id: string
          is_current: boolean
          lineage_id: string
          org_id: string | null
          schema_version: number
          source_service_id: string | null
          space_id: string | null
          status: string
          template_id: string | null
          title: string
          updated_at: string
          user_id: string
          version: number
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          copied_from?: string | null
          created_at?: string
          fields?: NonNullable<Json>
          id?: string
          is_current?: boolean
          lineage_id?: string
          org_id?: string | null
          schema_version?: number
          source_service_id?: string | null
          space_id?: string | null
          status?: string
          template_id?: string | null
          title: string
          updated_at?: string
          user_id: string
          version?: number
          workspace_id?: string | null
        }
        Update: {
          copied_from?: string | null
          created_at?: string
          fields?: NonNullable<Json>
          id?: string
          is_current?: boolean
          lineage_id?: string
          org_id?: string | null
          schema_version?: number
          source_service_id?: string | null
          space_id?: string | null
          status?: string
          template_id?: string | null
          title?: string
          updated_at?: string
          user_id?: string
          version?: number
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "offers_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offers_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "offers_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "client_workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      org_api_key_usage: {
        Row: {
          key_id: string
          request_count: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          key_id: string
          request_count?: number
          window_start: string
        }
        Update: {
          key_id?: string
          request_count?: number
          window_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_api_key_usage_key_id_fkey"
            columns: ["key_id"]
            isOneToOne: false
            referencedRelation: "org_api_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      org_api_keys: {
        Row: {
          created_at: string
          created_by: string
          expires_at: string | null
          id: string
          key_hash: string
          last_used_at: string | null
          name: string
          org_id: string
          revoked_at: string | null
          scopes: string[]
          space_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          expires_at?: string | null
          id?: string
          key_hash: string
          last_used_at?: string | null
          name: string
          org_id: string
          revoked_at?: string | null
          scopes: string[]
          space_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          expires_at?: string | null
          id?: string
          key_hash?: string
          last_used_at?: string | null
          name?: string
          org_id?: string
          revoked_at?: string | null
          scopes?: string[]
          space_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_api_keys_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_api_keys_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      org_audit_events: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          metadata: NonNullable<Json>
          org_id: string
          space_id: string | null
          target_id: string | null
          target_type: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          org_id: string
          space_id?: string | null
          target_id?: string | null
          target_type: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          org_id?: string
          space_id?: string | null
          target_id?: string | null
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_audit_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_audit_events_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      org_settings: {
        Row: {
          allowed_email_domains: string[]
          audit_retention_days: number
          link_previews: boolean
          notification_retention_days: number
          org_id: string
          report_link_retention_days: number
          require_guest_2fa: boolean
          require_staff_2fa: boolean
          sso_auto_join: boolean
          sso_only_staff: boolean
          sync_log_retention_days: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          allowed_email_domains?: string[]
          audit_retention_days?: number
          link_previews?: boolean
          notification_retention_days?: number
          org_id: string
          report_link_retention_days?: number
          require_guest_2fa?: boolean
          require_staff_2fa?: boolean
          sso_auto_join?: boolean
          sso_only_staff?: boolean
          sync_log_retention_days?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          allowed_email_domains?: string[]
          audit_retention_days?: number
          link_previews?: boolean
          notification_retention_days?: number
          org_id?: string
          report_link_retention_days?: number
          require_guest_2fa?: boolean
          require_staff_2fa?: boolean
          sso_auto_join?: boolean
          sso_only_staff?: boolean
          sync_log_retention_days?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      org_telegram_link_codes: {
        Row: {
          code_hash: string
          consumed_at: string | null
          created_by: string
          expires_at: string
          org_id: string
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          consumed_at?: string | null
          created_by: string
          expires_at: string
          org_id: string
        }
        Update: {
          code_hash?: string
          consumed_at?: string | null
          created_by?: string
          expires_at?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_telegram_link_codes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      org_telegram_links: {
        Row: {
          external_chat_id: string
          id: string
          last_seen_at: string | null
          linked_at: string
          linked_by: string
          notifications: NonNullable<Json>
          org_id: string
          revoked_at: string | null
          username: string | null
        }
        ComputedFields: never
        Insert: {
          external_chat_id: string
          id?: string
          last_seen_at?: string | null
          linked_at?: string
          linked_by: string
          notifications?: NonNullable<Json>
          org_id: string
          revoked_at?: string | null
          username?: string | null
        }
        Update: {
          external_chat_id?: string
          id?: string
          last_seen_at?: string | null
          linked_at?: string
          linked_by?: string
          notifications?: NonNullable<Json>
          org_id?: string
          revoked_at?: string | null
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_telegram_links_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      org_telegram_notifications: {
        Row: {
          attempts: number
          claim_until: string | null
          created_at: string
          dedupe_key: string
          delivered_at: string | null
          id: string
          kind: string
          link_id: string
          org_id: string
          target_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claim_until?: string | null
          created_at?: string
          dedupe_key: string
          delivered_at?: string | null
          id?: string
          kind: string
          link_id: string
          org_id: string
          target_id?: string | null
        }
        Update: {
          attempts?: number
          claim_until?: string | null
          created_at?: string
          dedupe_key?: string
          delivered_at?: string | null
          id?: string
          kind?: string
          link_id?: string
          org_id?: string
          target_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_telegram_notifications_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "org_telegram_links"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_telegram_notifications_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      org_webhook_delivery_logs: {
        Row: {
          attempt: number
          created_at: string
          dispatch_id: string
          endpoint_id: string
          error_code: string | null
          event_id: string
          id: string
          org_id: string
          status_code: number | null
        }
        ComputedFields: never
        Insert: {
          attempt: number
          created_at?: string
          dispatch_id: string
          endpoint_id: string
          error_code?: string | null
          event_id: string
          id?: string
          org_id: string
          status_code?: number | null
        }
        Update: {
          attempt?: number
          created_at?: string
          dispatch_id?: string
          endpoint_id?: string
          error_code?: string | null
          event_id?: string
          id?: string
          org_id?: string
          status_code?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "org_webhook_delivery_logs_dispatch_id_fkey"
            columns: ["dispatch_id"]
            isOneToOne: false
            referencedRelation: "org_webhook_dispatches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_webhook_delivery_logs_endpoint_id_fkey"
            columns: ["endpoint_id"]
            isOneToOne: false
            referencedRelation: "org_webhook_endpoints"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_webhook_delivery_logs_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "org_webhook_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_webhook_delivery_logs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      org_webhook_dispatches: {
        Row: {
          attempts: number
          created_at: string
          delivered_at: string | null
          endpoint_id: string
          event_id: string
          failed_at: string | null
          id: string
          last_status_code: number | null
          lease_expires_at: string | null
          next_attempt_at: string
          org_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          delivered_at?: string | null
          endpoint_id: string
          event_id: string
          failed_at?: string | null
          id?: string
          last_status_code?: number | null
          lease_expires_at?: string | null
          next_attempt_at?: string
          org_id: string
        }
        Update: {
          attempts?: number
          created_at?: string
          delivered_at?: string | null
          endpoint_id?: string
          event_id?: string
          failed_at?: string | null
          id?: string
          last_status_code?: number | null
          lease_expires_at?: string | null
          next_attempt_at?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_webhook_dispatches_endpoint_id_fkey"
            columns: ["endpoint_id"]
            isOneToOne: false
            referencedRelation: "org_webhook_endpoints"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_webhook_dispatches_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "org_webhook_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_webhook_dispatches_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      org_webhook_endpoints: {
        Row: {
          consecutive_failures: number
          created_at: string
          created_by: string
          disabled_at: string | null
          disabled_reason: string | null
          events: string[]
          id: string
          org_id: string
          secret_ciphertext: string
          url: string
        }
        ComputedFields: never
        Insert: {
          consecutive_failures?: number
          created_at?: string
          created_by: string
          disabled_at?: string | null
          disabled_reason?: string | null
          events: string[]
          id?: string
          org_id: string
          secret_ciphertext: string
          url: string
        }
        Update: {
          consecutive_failures?: number
          created_at?: string
          created_by?: string
          disabled_at?: string | null
          disabled_reason?: string | null
          events?: string[]
          id?: string
          org_id?: string
          secret_ciphertext?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_webhook_endpoints_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      org_webhook_events: {
        Row: {
          counts: NonNullable<Json>
          created_at: string
          event_type: string
          id: string
          org_id: string
          space_id: string | null
          target_id: string | null
        }
        ComputedFields: never
        Insert: {
          counts?: NonNullable<Json>
          created_at?: string
          event_type: string
          id?: string
          org_id: string
          space_id?: string | null
          target_id?: string | null
        }
        Update: {
          counts?: NonNullable<Json>
          created_at?: string
          event_type?: string
          id?: string
          org_id?: string
          space_id?: string | null
          target_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_webhook_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_webhook_events_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      orgs: {
        Row: {
          brand_color: string | null
          brand_logo_path: string | null
          created_at: string
          created_by: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          brand_color?: string | null
          brand_logo_path?: string | null
          created_at?: string
          created_by: string
          id?: string
          name: string
        }
        Update: {
          brand_color?: string | null
          brand_logo_path?: string | null
          created_at?: string
          created_by?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      outreach_messages: {
        Row: {
          channel: string
          client_approval_hash: string | null
          content: string
          created_at: string
          id: string
          org_id: string | null
          prospect_id: string
          sender_identity_id: string | null
          space_id: string | null
          tone: string | null
          updated_at: string
          used_knowledge: string[]
          user_id: string
          verification: Json | null
        }
        ComputedFields: never
        Insert: {
          channel: string
          client_approval_hash?: string | null
          content: string
          created_at?: string
          id?: string
          org_id?: string | null
          prospect_id: string
          sender_identity_id?: string | null
          space_id?: string | null
          tone?: string | null
          updated_at?: string
          used_knowledge?: string[]
          user_id: string
          verification?: Json | null
        }
        Update: {
          channel?: string
          client_approval_hash?: string | null
          content?: string
          created_at?: string
          id?: string
          org_id?: string | null
          prospect_id?: string
          sender_identity_id?: string | null
          space_id?: string | null
          tone?: string | null
          updated_at?: string
          used_knowledge?: string[]
          user_id?: string
          verification?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "outreach_messages_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_messages_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_messages_sender_identity_id_fkey"
            columns: ["sender_identity_id"]
            isOneToOne: false
            referencedRelation: "sender_identities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outreach_messages_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      playbook_versions: {
        Row: {
          applies_to: NonNullable<Json>
          banned_claims: string[]
          channel_mix: string[]
          created_at: string
          description: string
          icp: string
          id: string
          name: string
          offer_angle: string
          playbook_id: string
          steps: NonNullable<Json>
          tone: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          applies_to: NonNullable<Json>
          banned_claims?: string[]
          channel_mix?: string[]
          created_at?: string
          description: string
          icp?: string
          id?: string
          name: string
          offer_angle?: string
          playbook_id: string
          steps: NonNullable<Json>
          tone?: string
          user_id: string
          version: number
        }
        Update: {
          applies_to?: NonNullable<Json>
          banned_claims?: string[]
          channel_mix?: string[]
          created_at?: string
          description?: string
          icp?: string
          id?: string
          name?: string
          offer_angle?: string
          playbook_id?: string
          steps?: NonNullable<Json>
          tone?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "playbook_versions_playbook_id_fkey"
            columns: ["playbook_id"]
            isOneToOne: false
            referencedRelation: "agent_playbooks"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          account_type: string | null
          agency_description: string | null
          agency_name: string | null
          ai_context: NonNullable<Json>
          brand_color: string | null
          brand_logo_url: string | null
          client_size: string | null
          country: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          knowledge_use_org: boolean
          onboarded: boolean
          outreach_length: string
          outreach_tone: string
          scoring_weights: Json | null
          target_industries: string | null
          target_markets: string | null
          updated_at: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          account_type?: string | null
          agency_description?: string | null
          agency_name?: string | null
          ai_context?: NonNullable<Json>
          brand_color?: string | null
          brand_logo_url?: string | null
          client_size?: string | null
          country?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          knowledge_use_org?: boolean
          onboarded?: boolean
          outreach_length?: string
          outreach_tone?: string
          scoring_weights?: Json | null
          target_industries?: string | null
          target_markets?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          account_type?: string | null
          agency_description?: string | null
          agency_name?: string | null
          ai_context?: NonNullable<Json>
          brand_color?: string | null
          brand_logo_url?: string | null
          client_size?: string | null
          country?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          knowledge_use_org?: boolean
          onboarded?: boolean
          outreach_length?: string
          outreach_tone?: string
          scoring_weights?: Json | null
          target_industries?: string | null
          target_markets?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: []
      }
      proof_attachments: {
        Row: {
          created_at: string
          finding_id: string
          id: string
          new_verification_id: string | null
          proof_id: string
          resolved: boolean
          rule: string
          user_id: string
          verification_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          finding_id: string
          id?: string
          new_verification_id?: string | null
          proof_id: string
          resolved?: boolean
          rule: string
          user_id: string
          verification_id: string
        }
        Update: {
          created_at?: string
          finding_id?: string
          id?: string
          new_verification_id?: string | null
          proof_id?: string
          resolved?: boolean
          rule?: string
          user_id?: string
          verification_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "proof_attachments_proof_id_fkey"
            columns: ["proof_id"]
            isOneToOne: false
            referencedRelation: "proof_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proof_attachments_verification_id_fkey"
            columns: ["verification_id"]
            isOneToOne: false
            referencedRelation: "verifications"
            referencedColumns: ["id"]
          },
        ]
      }
      proof_items: {
        Row: {
          copied_from: string | null
          created_at: string
          detail: string | null
          file_path: string | null
          id: string
          kind: string
          metric: string | null
          org_id: string | null
          source_url: string | null
          space_id: string | null
          title: string
          user_id: string
          verified_at: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          copied_from?: string | null
          created_at?: string
          detail?: string | null
          file_path?: string | null
          id?: string
          kind: string
          metric?: string | null
          org_id?: string | null
          source_url?: string | null
          space_id?: string | null
          title: string
          user_id: string
          verified_at?: string | null
          workspace_id?: string | null
        }
        Update: {
          copied_from?: string | null
          created_at?: string
          detail?: string | null
          file_path?: string | null
          id?: string
          kind?: string
          metric?: string | null
          org_id?: string | null
          source_url?: string | null
          space_id?: string | null
          title?: string
          user_id?: string
          verified_at?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "proof_items_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proof_items_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      prospect_activities: {
        Row: {
          channel: string | null
          created_at: string
          detail: string | null
          due_at: string | null
          id: string
          kind: string
          org_id: string | null
          prospect_id: string
          sender_identity_id: string | null
          space_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel?: string | null
          created_at?: string
          detail?: string | null
          due_at?: string | null
          id?: string
          kind: string
          org_id?: string | null
          prospect_id: string
          sender_identity_id?: string | null
          space_id?: string | null
          user_id: string
        }
        Update: {
          channel?: string | null
          created_at?: string
          detail?: string | null
          due_at?: string | null
          id?: string
          kind?: string
          org_id?: string | null
          prospect_id?: string
          sender_identity_id?: string | null
          space_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_activities_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_activities_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_activities_sender_identity_id_fkey"
            columns: ["sender_identity_id"]
            isOneToOne: false
            referencedRelation: "sender_identities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_activities_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      prospect_bulk_jobs: {
        Row: {
          cancel_requested: boolean
          claim_expires_at: string | null
          created_at: string
          failed: number
          finished_at: string | null
          id: string
          kind: string
          org_id: string | null
          payload: NonNullable<Json>
          processed: number
          prospect_ids: string[]
          request_key: string
          space_id: string | null
          status: string
          succeeded: number
          summary: NonNullable<Json>
          total: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cancel_requested?: boolean
          claim_expires_at?: string | null
          created_at?: string
          failed?: number
          finished_at?: string | null
          id?: string
          kind: string
          org_id?: string | null
          payload?: NonNullable<Json>
          processed?: number
          prospect_ids: string[]
          request_key: string
          space_id?: string | null
          status?: string
          succeeded?: number
          summary?: NonNullable<Json>
          total: number
          updated_at?: string
          user_id: string
        }
        Update: {
          cancel_requested?: boolean
          claim_expires_at?: string | null
          created_at?: string
          failed?: number
          finished_at?: string | null
          id?: string
          kind?: string
          org_id?: string | null
          payload?: NonNullable<Json>
          processed?: number
          prospect_ids?: string[]
          request_key?: string
          space_id?: string | null
          status?: string
          succeeded?: number
          summary?: NonNullable<Json>
          total?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_bulk_jobs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_bulk_jobs_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      prospect_custom_field_definitions: {
        Row: {
          created_at: string
          field_type: string
          id: string
          name: string
          options: NonNullable<Json>
          org_id: string | null
          position: number
          space_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          field_type: string
          id?: string
          name: string
          options?: NonNullable<Json>
          org_id?: string | null
          position?: number
          space_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          field_type?: string
          id?: string
          name?: string
          options?: NonNullable<Json>
          org_id?: string | null
          position?: number
          space_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_custom_fields_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_custom_fields_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      prospect_notes: {
        Row: {
          content: string
          created_at: string
          id: string
          org_id: string | null
          prospect_id: string
          space_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          org_id?: string | null
          prospect_id: string
          space_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          org_id?: string | null
          prospect_id?: string
          space_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_notes_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_notes_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_notes_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      prospect_people: {
        Row: {
          created_at: string
          fetched_at: string
          full_name: string
          id: string
          org_id: string | null
          prospect_id: string
          public_email: string | null
          public_phone: string | null
          role_group: string
          role_title: string
          seniority: string
          source_date: string | null
          source_url: string
          space_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fetched_at: string
          full_name: string
          id?: string
          org_id?: string | null
          prospect_id: string
          public_email?: string | null
          public_phone?: string | null
          role_group: string
          role_title: string
          seniority: string
          source_date?: string | null
          source_url: string
          space_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          fetched_at?: string
          full_name?: string
          id?: string
          org_id?: string | null
          prospect_id?: string
          public_email?: string | null
          public_phone?: string | null
          role_group?: string
          role_title?: string
          seniority?: string
          source_date?: string | null
          source_url?: string
          space_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_people_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_people_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_people_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_people_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      prospect_people_removals: {
        Row: {
          name_hash: string
          org_id: string | null
          prospect_id: string
          space_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          name_hash: string
          org_id?: string | null
          prospect_id: string
          space_id?: string | null
          user_id: string
        }
        Update: {
          name_hash?: string
          org_id?: string | null
          prospect_id?: string
          space_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_people_removals_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_people_removals_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_people_removals_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_people_removals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      prospect_research_runs: {
        Row: {
          created_at: string
          credit_cost: number
          failures: NonNullable<Json>
          id: string
          ideal_client_brief: NonNullable<Json>
          org_id: string | null
          prospect_id: string
          report: NonNullable<Json>
          research_mode: string
          space_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credit_cost?: number
          failures?: NonNullable<Json>
          id?: string
          ideal_client_brief?: NonNullable<Json>
          org_id?: string | null
          prospect_id: string
          report: NonNullable<Json>
          research_mode: string
          space_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          credit_cost?: number
          failures?: NonNullable<Json>
          id?: string
          ideal_client_brief?: NonNullable<Json>
          org_id?: string | null
          prospect_id?: string
          report?: NonNullable<Json>
          research_mode?: string
          space_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_research_runs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_research_runs_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_research_runs_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_research_runs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      prospect_saved_views: {
        Row: {
          created_at: string
          filters: NonNullable<Json>
          id: string
          name: string
          org_id: string | null
          shared: boolean
          space_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          filters?: NonNullable<Json>
          id?: string
          name: string
          org_id?: string | null
          shared?: boolean
          space_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          filters?: NonNullable<Json>
          id?: string
          name?: string
          org_id?: string | null
          shared?: boolean
          space_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_saved_views_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_saved_views_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      prospect_signals: {
        Row: {
          created_at: string
          detail: string
          id: string
          kind: string
          observed_at: string
          org_id: string | null
          prospect_id: string
          source_date: string | null
          space_id: string | null
          title: string
          url: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail: string
          id?: string
          kind: string
          observed_at: string
          org_id?: string | null
          prospect_id: string
          source_date?: string | null
          space_id?: string | null
          title: string
          url: string
          user_id: string
        }
        Update: {
          created_at?: string
          detail?: string
          id?: string
          kind?: string
          observed_at?: string
          org_id?: string | null
          prospect_id?: string
          source_date?: string | null
          space_id?: string | null
          title?: string
          url?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_signals_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_signals_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_signals_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_signals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      prospect_tags: {
        Row: {
          created_at: string
          id: string
          name: string
          org_id: string | null
          space_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          org_id?: string | null
          space_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          org_id?: string | null
          space_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prospect_tags_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospect_tags_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      prospects: {
        Row: {
          assignee_id: string | null
          business_name: string
          city: string | null
          confidence_score: number | null
          country: string | null
          created_at: string
          custom_fields: NonNullable<Json>
          facebook: string | null
          fit_score: number | null
          follow_up_step: number
          has_contact: boolean
          id: string
          industry: string
          instagram: string | null
          last_activity_at: string | null
          linkedin: string | null
          next_action: string | null
          next_action_due: string | null
          notes: string | null
          opportunity_score: number | null
          org_id: string | null
          outcome: string | null
          outcome_reason: string | null
          owner_label: string | null
          people_count: number
          priority: string | null
          recommended_service: string | null
          research_mode: string
          score_factors: NonNullable<Json>
          scored_at: string | null
          source: string | null
          source_mission_id: string | null
          space_id: string | null
          stage_changed_at: string | null
          starred: boolean
          status: string
          tags: string[]
          team_company_key: string | null
          timing_score: number | null
          top_opportunity: string | null
          updated_at: string
          user_id: string
          website: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          assignee_id?: string | null
          business_name: string
          city?: string | null
          confidence_score?: number | null
          country?: string | null
          created_at?: string
          custom_fields?: NonNullable<Json>
          facebook?: string | null
          fit_score?: number | null
          follow_up_step?: number
          has_contact?: boolean
          id?: string
          industry: string
          instagram?: string | null
          last_activity_at?: string | null
          linkedin?: string | null
          next_action?: string | null
          next_action_due?: string | null
          notes?: string | null
          opportunity_score?: number | null
          org_id?: string | null
          outcome?: string | null
          outcome_reason?: string | null
          owner_label?: string | null
          people_count?: number
          priority?: string | null
          recommended_service?: string | null
          research_mode?: string
          score_factors?: NonNullable<Json>
          scored_at?: string | null
          source?: string | null
          source_mission_id?: string | null
          space_id?: string | null
          stage_changed_at?: string | null
          starred?: boolean
          status?: string
          tags?: string[]
          team_company_key?: string | null
          timing_score?: number | null
          top_opportunity?: string | null
          updated_at?: string
          user_id: string
          website?: string | null
          workspace_id?: string | null
        }
        Update: {
          assignee_id?: string | null
          business_name?: string
          city?: string | null
          confidence_score?: number | null
          country?: string | null
          created_at?: string
          custom_fields?: NonNullable<Json>
          facebook?: string | null
          fit_score?: number | null
          follow_up_step?: number
          has_contact?: boolean
          id?: string
          industry?: string
          instagram?: string | null
          last_activity_at?: string | null
          linkedin?: string | null
          next_action?: string | null
          next_action_due?: string | null
          notes?: string | null
          opportunity_score?: number | null
          org_id?: string | null
          outcome?: string | null
          outcome_reason?: string | null
          owner_label?: string | null
          people_count?: number
          priority?: string | null
          recommended_service?: string | null
          research_mode?: string
          score_factors?: NonNullable<Json>
          scored_at?: string | null
          source?: string | null
          source_mission_id?: string | null
          space_id?: string | null
          stage_changed_at?: string | null
          starred?: boolean
          status?: string
          tags?: string[]
          team_company_key?: string | null
          timing_score?: number | null
          top_opportunity?: string | null
          updated_at?: string
          user_id?: string
          website?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "prospects_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospects_source_mission_id_fkey"
            columns: ["source_mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prospects_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "prospects_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "client_workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          action: string
          count: number
          subject: string
          updated_at: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          action: string
          count?: number
          subject: string
          updated_at?: string
          window_start: string
        }
        Update: {
          action?: string
          count?: number
          subject?: string
          updated_at?: string
          window_start?: string
        }
        Relationships: []
      }
      report_links: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          org_id: string
          report_id: string
          revoked_at: string | null
          space_id: string
          token_hash: string
          views: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          org_id: string
          report_id: string
          revoked_at?: string | null
          space_id: string
          token_hash: string
          views?: number
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          org_id?: string
          report_id?: string
          revoked_at?: string | null
          space_id?: string
          token_hash?: string
          views?: number
        }
        Relationships: [
          {
            foreignKeyName: "report_links_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_links_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "client_reports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_links_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      routine_runs: {
        Row: {
          chain_depth: number
          error_code: string | null
          finished_at: string | null
          id: string
          mission_id: string | null
          prospect_id: string | null
          routine_id: string
          started_at: string
          status: string
          trigger_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chain_depth?: number
          error_code?: string | null
          finished_at?: string | null
          id?: string
          mission_id?: string | null
          prospect_id?: string | null
          routine_id: string
          started_at?: string
          status?: string
          trigger_key: string
          user_id: string
        }
        Update: {
          chain_depth?: number
          error_code?: string | null
          finished_at?: string | null
          id?: string
          mission_id?: string | null
          prospect_id?: string | null
          routine_id?: string
          started_at?: string
          status?: string
          trigger_key?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "routine_runs_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "routine_runs_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "routine_runs_routine_id_fkey"
            columns: ["routine_id"]
            isOneToOne: false
            referencedRelation: "agent_routines"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_items: {
        Row: {
          created_at: string
          message_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          message_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          message_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_items_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      sender_identities: {
        Row: {
          created_at: string
          daily_send_cap: number
          domain_verified: boolean
          from_email: string
          from_name: string
          id: string
          org_id: string | null
          physical_address: string | null
          reply_to: string | null
          signature: string
          space_id: string | null
          updated_at: string
          user_id: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          daily_send_cap?: number
          domain_verified?: boolean
          from_email: string
          from_name: string
          id?: string
          org_id?: string | null
          physical_address?: string | null
          reply_to?: string | null
          signature?: string
          space_id?: string | null
          updated_at?: string
          user_id: string
          verified_at?: string | null
        }
        Update: {
          created_at?: string
          daily_send_cap?: number
          domain_verified?: boolean
          from_email?: string
          from_name?: string
          id?: string
          org_id?: string | null
          physical_address?: string | null
          reply_to?: string | null
          signature?: string
          space_id?: string | null
          updated_at?: string
          user_id?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sender_identities_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sender_identities_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_monitors: {
        Row: {
          approved_at: string
          cadence_days: number
          created_at: string
          id: string
          kinds: string[]
          last_flags: NonNullable<Json>
          last_hash: string | null
          last_run_at: string | null
          next_run_at: string
          org_id: string | null
          prospect_id: string
          space_id: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string
          cadence_days?: number
          created_at?: string
          id?: string
          kinds?: string[]
          last_flags?: NonNullable<Json>
          last_hash?: string | null
          last_run_at?: string | null
          next_run_at?: string
          org_id?: string | null
          prospect_id: string
          space_id?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          approved_at?: string
          cadence_days?: number
          created_at?: string
          id?: string
          kinds?: string[]
          last_flags?: NonNullable<Json>
          last_hash?: string | null
          last_run_at?: string | null
          next_run_at?: string
          org_id?: string | null
          prospect_id?: string
          space_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "signal_monitors_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signal_monitors_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signal_monitors_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      signal_runs: {
        Row: {
          checked_at: string | null
          created_at: string
          detail: string | null
          id: string
          monitor_id: string
          run_date: string
          source_url: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string | null
          created_at?: string
          detail?: string | null
          id?: string
          monitor_id: string
          run_date: string
          source_url?: string | null
          status?: string
          user_id: string
        }
        Update: {
          checked_at?: string | null
          created_at?: string
          detail?: string | null
          id?: string
          monitor_id?: string
          run_date?: string
          source_url?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "signal_runs_monitor_id_fkey"
            columns: ["monitor_id"]
            isOneToOne: false
            referencedRelation: "signal_monitors"
            referencedColumns: ["id"]
          },
        ]
      }
      signals: {
        Row: {
          checked_at: string
          confidence: string
          created_at: string
          dedupe_key: string
          excerpt: string | null
          id: string
          kind: string
          org_id: string | null
          prospect_id: string
          source_url: string
          space_id: string | null
          status: string
          summary: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          checked_at: string
          confidence?: string
          created_at?: string
          dedupe_key: string
          excerpt?: string | null
          id?: string
          kind: string
          org_id?: string | null
          prospect_id: string
          source_url: string
          space_id?: string | null
          status?: string
          summary: string
          user_id: string
        }
        Update: {
          checked_at?: string
          confidence?: string
          created_at?: string
          dedupe_key?: string
          excerpt?: string | null
          id?: string
          kind?: string
          org_id?: string | null
          prospect_id?: string
          source_url?: string
          space_id?: string | null
          status?: string
          summary?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "signals_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signals_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signals_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      space_activity: {
        Row: {
          actor_id: string
          created_at: string
          detail: string
          id: string
          org_id: string
          space_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          detail: string
          id?: string
          org_id: string
          space_id?: string | null
        }
        Update: {
          actor_id?: string
          created_at?: string
          detail?: string
          id?: string
          org_id?: string
          space_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "space_activity_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "space_activity_org_id_space_id_fkey"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      space_docs: {
        Row: {
          archived_at: string | null
          body: string
          body_json: NonNullable<Json>
          body_text: string
          client_visible: boolean
          created_at: string
          created_by: string
          icon: string | null
          id: string
          image_paths: string[]
          org_id: string
          parent_id: string | null
          position: number
          space_id: string
          title: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          body?: string
          body_json?: NonNullable<Json>
          body_text?: string
          client_visible?: boolean
          created_at?: string
          created_by?: string
          icon?: string | null
          id?: string
          image_paths?: string[]
          org_id: string
          parent_id?: string | null
          position?: number
          space_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          archived_at?: string | null
          body?: string
          body_json?: NonNullable<Json>
          body_text?: string
          client_visible?: boolean
          created_at?: string
          created_by?: string
          icon?: string | null
          id?: string
          image_paths?: string[]
          org_id?: string
          parent_id?: string | null
          position?: number
          space_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "space_docs_org_id_space_id_fkey"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "space_docs_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "space_docs"
            referencedColumns: ["id"]
          },
        ]
      }
      space_members: {
        Row: {
          created_at: string
          org_id: string
          space_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          org_id: string
          space_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          org_id?: string
          space_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "space_members_org_id_space_id_fkey"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "space_members_org_id_user_id_fkey"
            columns: ["org_id", "user_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["org_id", "user_id"]
          },
        ]
      }
      space_tasks: {
        Row: {
          created_at: string
          created_by: string
          due_date: string | null
          id: string
          org_id: string
          space_id: string
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string
          due_date?: string | null
          id?: string
          org_id: string
          space_id: string
          status?: string
          title: string
        }
        Update: {
          created_at?: string
          created_by?: string
          due_date?: string | null
          id?: string
          org_id?: string
          space_id?: string
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "space_tasks_org_id_space_id_fkey"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      spaces: {
        Row: {
          archived_at: string | null
          brand_color: string | null
          brand_logo_path: string | null
          created_at: string
          id: string
          is_house: boolean
          kind: string
          name: string
          org_id: string
          target_meetings_per_month: number | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          brand_color?: string | null
          brand_logo_path?: string | null
          created_at?: string
          id?: string
          is_house?: boolean
          kind: string
          name: string
          org_id: string
          target_meetings_per_month?: number | null
        }
        Update: {
          archived_at?: string | null
          brand_color?: string | null
          brand_logo_path?: string | null
          created_at?: string
          id?: string
          is_house?: boolean
          kind?: string
          name?: string
          org_id?: string
          target_meetings_per_month?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "spaces_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          id: string
          plan: string
          status: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          id?: string
          plan?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          id?: string
          plan?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      suppression_entries: {
        Row: {
          created_at: string
          created_by: string
          display: string
          id: string
          kind: string
          org_id: string | null
          space_id: string | null
          user_id: string
          value_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          display: string
          id?: string
          kind: string
          org_id?: string | null
          space_id?: string | null
          user_id: string
          value_hash: string
        }
        Update: {
          created_at?: string
          created_by?: string
          display?: string
          id?: string
          kind?: string
          org_id?: string | null
          space_id?: string | null
          user_id?: string
          value_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "suppression_entries_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "suppression_entries_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      task_activity: {
        Row: {
          actor_id: string | null
          created_at: string
          from: Json | null
          id: string
          kind: string
          task_id: string
          to: Json | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          from?: Json | null
          id?: string
          kind: string
          task_id: string
          to?: Json | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          from?: Json | null
          id?: string
          kind?: string
          task_id?: string
          to?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "task_activity_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_agent_assignees: {
        Row: {
          agent_id: string
          agent_task_id: string | null
          approval_id: string | null
          assigned_by: string
          claim_expires_at: string | null
          created_at: string
          error_code: string | null
          id: string
          last_run_at: string | null
          mission_id: string | null
          org_id: string
          pending_status_id: string | null
          runs: number
          space_id: string
          status: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          agent_task_id?: string | null
          approval_id?: string | null
          assigned_by: string
          claim_expires_at?: string | null
          created_at?: string
          error_code?: string | null
          id?: string
          last_run_at?: string | null
          mission_id?: string | null
          org_id: string
          pending_status_id?: string | null
          runs?: number
          space_id: string
          status?: string
          task_id: string
        }
        Update: {
          agent_id?: string
          agent_task_id?: string | null
          approval_id?: string | null
          assigned_by?: string
          claim_expires_at?: string | null
          created_at?: string
          error_code?: string | null
          id?: string
          last_run_at?: string | null
          mission_id?: string | null
          org_id?: string
          pending_status_id?: string | null
          runs?: number
          space_id?: string
          status?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_agent_assignees_agent_task_id_fkey"
            columns: ["agent_task_id"]
            isOneToOne: false
            referencedRelation: "agent_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_agent_assignees_approval_id_fkey"
            columns: ["approval_id"]
            isOneToOne: false
            referencedRelation: "agent_action_approvals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_agent_assignees_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_agent_assignees_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_agent_assignees_pending_status_id_fkey"
            columns: ["pending_status_id"]
            isOneToOne: false
            referencedRelation: "task_statuses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_agent_assignees_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_assignees: {
        Row: {
          assigned_by: string
          created_at: string
          task_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_by: string
          created_at?: string
          task_id: string
          user_id: string
        }
        Update: {
          assigned_by?: string
          created_at?: string
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_assignees_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_attachments: {
        Row: {
          created_at: string
          id: string
          mime: string
          name: string
          org_id: string
          path: string
          size: number
          task_id: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          mime: string
          name: string
          org_id: string
          path: string
          size: number
          task_id: string
          uploaded_by: string
        }
        Update: {
          created_at?: string
          id?: string
          mime?: string
          name?: string
          org_id?: string
          path?: string
          size?: number
          task_id?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_attachments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_attachments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_checklist_items: {
        Row: {
          done: boolean
          id: string
          position: number
          task_id: string
          text: string
        }
        ComputedFields: never
        Insert: {
          done?: boolean
          id?: string
          position?: number
          task_id: string
          text: string
        }
        Update: {
          done?: boolean
          id?: string
          position?: number
          task_id?: string
          text?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_checklist_items_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_comments: {
        Row: {
          agent_id: string | null
          author_id: string
          body: string
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          internal: boolean
          mentions: string[]
          org_id: string
          task_id: string
          used_knowledge: string[]
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          author_id: string
          body: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          internal?: boolean
          mentions?: string[]
          org_id: string
          task_id: string
          used_knowledge?: string[]
        }
        Update: {
          agent_id?: string | null
          author_id?: string
          body?: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          internal?: boolean
          mentions?: string[]
          org_id?: string
          task_id?: string
          used_knowledge?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "task_comments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_comments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_lists: {
        Row: {
          archived_at: string | null
          created_at: string
          created_by: string
          id: string
          name: string
          org_id: string
          position: number
          space_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          created_at?: string
          created_by: string
          id?: string
          name: string
          org_id: string
          position?: number
          space_id: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          created_by?: string
          id?: string
          name?: string
          org_id?: string
          position?: number
          space_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_lists_org_id_space_id_fkey"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      task_statuses: {
        Row: {
          category: string
          color: string
          id: string
          name: string
          org_id: string
          position: number
          space_id: string
        }
        ComputedFields: never
        Insert: {
          category: string
          color: string
          id?: string
          name: string
          org_id: string
          position?: number
          space_id: string
        }
        Update: {
          category?: string
          color?: string
          id?: string
          name?: string
          org_id?: string
          position?: number
          space_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_statuses_org_id_space_id_fkey"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      task_uploads: {
        Row: {
          attached_at: string | null
          expires_at: string
          mime: string
          name: string
          path: string
          size: number
          task_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attached_at?: string | null
          expires_at?: string
          mime: string
          name: string
          path: string
          size: number
          task_id: string
          user_id: string
        }
        Update: {
          attached_at?: string | null
          expires_at?: string
          mime?: string
          name?: string
          path?: string
          size?: number
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_uploads_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_watchers: {
        Row: {
          task_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          task_id: string
          user_id: string
        }
        Update: {
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_watchers_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          archived_at: string | null
          client_visible: boolean
          completed_at: string | null
          created_at: string
          created_by: string
          description: string
          due_date: string | null
          estimate_minutes: number | null
          id: string
          legacy_agency_task_id: string | null
          legacy_space_task_id: string | null
          list_id: string
          org_id: string
          parent_id: string | null
          position: number
          priority: string | null
          prospect_id: string | null
          space_id: string
          start_date: string | null
          status_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          client_visible?: boolean
          completed_at?: string | null
          created_at?: string
          created_by: string
          description?: string
          due_date?: string | null
          estimate_minutes?: number | null
          id?: string
          legacy_agency_task_id?: string | null
          legacy_space_task_id?: string | null
          list_id: string
          org_id: string
          parent_id?: string | null
          position?: number
          priority?: string | null
          prospect_id?: string | null
          space_id: string
          start_date?: string | null
          status_id: string
          title: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          client_visible?: boolean
          completed_at?: string | null
          created_at?: string
          created_by?: string
          description?: string
          due_date?: string | null
          estimate_minutes?: number | null
          id?: string
          legacy_agency_task_id?: string | null
          legacy_space_task_id?: string | null
          list_id?: string
          org_id?: string
          parent_id?: string | null
          position?: number
          priority?: string | null
          prospect_id?: string | null
          space_id?: string
          start_date?: string | null
          status_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_list_id_org_id_space_id_fkey"
            columns: ["list_id", "org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "task_lists"
            referencedColumns: ["id", "org_id", "space_id"]
          },
          {
            foreignKeyName: "tasks_org_id_space_id_fkey"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "tasks_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_prospect_id_fkey"
            columns: ["prospect_id"]
            isOneToOne: false
            referencedRelation: "prospects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_status_id_org_id_space_id_fkey"
            columns: ["status_id", "org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "task_statuses"
            referencedColumns: ["id", "org_id", "space_id"]
          },
        ]
      }
      telegram_unknown_chats: {
        Row: {
          chat_hash: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          chat_hash: string
          created_at?: string
        }
        Update: {
          chat_hash?: string
          created_at?: string
        }
        Relationships: []
      }
      telegram_updates: {
        Row: {
          received_at: string
          update_id: number
        }
        ComputedFields: never
        Insert: {
          received_at?: string
          update_id: number
        }
        Update: {
          received_at?: string
          update_id?: number
        }
        Relationships: []
      }
      update_share_log: {
        Row: {
          created_at: string
          dedupe_key: string
          message_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dedupe_key: string
          message_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          dedupe_key?: string
          message_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      update_shares: {
        Row: {
          channel_id: string
          enabled: boolean
          events: string[]
          include_deal_value: boolean
          org_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          enabled?: boolean
          events?: string[]
          include_deal_value?: boolean
          org_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          channel_id?: string
          enabled?: boolean
          events?: string[]
          include_deal_value?: boolean
          org_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "update_shares_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "update_shares_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      usage_ledger: {
        Row: {
          acted_by: string | null
          billing_period: string
          created_at: string
          effective_tier: string
          id: string
          idempotency_key: string
          kind: string
          org_id: string | null
          quantity: number
          quota_limit: number
          reason: string | null
          ref_id: string | null
          settled_at: string | null
          space_id: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acted_by?: string | null
          billing_period: string
          created_at?: string
          effective_tier: string
          id?: string
          idempotency_key: string
          kind: string
          org_id?: string | null
          quantity?: number
          quota_limit: number
          reason?: string | null
          ref_id?: string | null
          settled_at?: string | null
          space_id?: string | null
          status?: string
          user_id: string
        }
        Update: {
          acted_by?: string | null
          billing_period?: string
          created_at?: string
          effective_tier?: string
          id?: string
          idempotency_key?: string
          kind?: string
          org_id?: string | null
          quantity?: number
          quota_limit?: number
          reason?: string | null
          ref_id?: string | null
          settled_at?: string | null
          space_id?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "usage_ledger_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usage_ledger_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      usage_periods: {
        Row: {
          analyses_used: number
          analysis_limit: number
          billing_period: string
          created_at: string
          id: string
          lead_reveal_limit: number
          lead_reveals_used: number
          outreach_used: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          analyses_used?: number
          analysis_limit?: number
          billing_period: string
          created_at?: string
          id?: string
          lead_reveal_limit?: number
          lead_reveals_used?: number
          outreach_used?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          analyses_used?: number
          analysis_limit?: number
          billing_period?: string
          created_at?: string
          id?: string
          lead_reveal_limit?: number
          lead_reveals_used?: number
          outreach_used?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_services: {
        Row: {
          created_at: string
          description: string | null
          id: string
          ideal_customer: string | null
          problems_solved: string | null
          proof: string | null
          service_name: string
          typical_pricing: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          ideal_customer?: string | null
          problems_solved?: string | null
          proof?: string | null
          service_name: string
          typical_pricing?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          ideal_customer?: string | null
          problems_solved?: string | null
          proof?: string | null
          service_name?: string
          typical_pricing?: string | null
          user_id?: string
        }
        Relationships: []
      }
      verification_findings: {
        Row: {
          created_at: string
          evidence_ids: string[]
          id: string
          origin: string
          overrule_reason: string | null
          reason: string
          resolved: string
          resolved_at: string | null
          resolved_by: string | null
          rule: string
          sentence: string
          sentence_index: number | null
          severity: string
          suggestion: string | null
          user_id: string
          verification_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          evidence_ids?: string[]
          id?: string
          origin: string
          overrule_reason?: string | null
          reason?: string
          resolved?: string
          resolved_at?: string | null
          resolved_by?: string | null
          rule: string
          sentence?: string
          sentence_index?: number | null
          severity: string
          suggestion?: string | null
          user_id: string
          verification_id: string
        }
        Update: {
          created_at?: string
          evidence_ids?: string[]
          id?: string
          origin?: string
          overrule_reason?: string | null
          reason?: string
          resolved?: string
          resolved_at?: string | null
          resolved_by?: string | null
          rule?: string
          sentence?: string
          sentence_index?: number | null
          severity?: string
          suggestion?: string | null
          user_id?: string
          verification_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "verification_findings_verification_id_fkey"
            columns: ["verification_id"]
            isOneToOne: false
            referencedRelation: "verifications"
            referencedColumns: ["id"]
          },
        ]
      }
      verifications: {
        Row: {
          ai_checked: boolean
          ai_status: string
          author_agent: string | null
          body_hash: string
          checked_at: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          kind: string
          mission_id: string | null
          org_id: string | null
          prospect_id: string | null
          rounds: number
          rulebook_version: number
          sentences: NonNullable<Json>
          source_id: string
          source_kind: string
          space_id: string | null
          status: string
          title: string
          user_id: string
          verdict: string
          version: number
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          ai_checked?: boolean
          ai_status?: string
          author_agent?: string | null
          body_hash: string
          checked_at?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          kind: string
          mission_id?: string | null
          org_id?: string | null
          prospect_id?: string | null
          rounds?: number
          rulebook_version?: number
          sentences?: NonNullable<Json>
          source_id: string
          source_kind: string
          space_id?: string | null
          status?: string
          title?: string
          user_id: string
          verdict: string
          version?: number
          workspace_id?: string | null
        }
        Update: {
          ai_checked?: boolean
          ai_status?: string
          author_agent?: string | null
          body_hash?: string
          checked_at?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          kind?: string
          mission_id?: string | null
          org_id?: string | null
          prospect_id?: string | null
          rounds?: number
          rulebook_version?: number
          sentences?: NonNullable<Json>
          source_id?: string
          source_kind?: string
          space_id?: string | null
          status?: string
          title?: string
          user_id?: string
          verdict?: string
          version?: number
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "verifications_org_fk"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verifications_space_fk"
            columns: ["org_id", "space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      verifier_ai_cache: {
        Row: {
          body_hash: string
          result: Json | null
          source_id: string
          state: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body_hash: string
          result?: Json | null
          source_id: string
          state?: string
          user_id: string
        }
        Update: {
          body_hash?: string
          result?: Json | null
          source_id?: string
          state?: string
          user_id?: string
        }
        Relationships: []
      }
      verifier_org_rulebooks: {
        Row: {
          copied_from: string | null
          created_at: string
          created_by: string | null
          org_id: string
          snapshot: NonNullable<Json>
          version: number
        }
        ComputedFields: never
        Insert: {
          copied_from?: string | null
          created_at?: string
          created_by?: string | null
          org_id: string
          snapshot?: NonNullable<Json>
          version: number
        }
        Update: {
          copied_from?: string | null
          created_at?: string
          created_by?: string | null
          org_id?: string
          snapshot?: NonNullable<Json>
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "verifier_org_rulebooks_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      verifier_org_rules: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          created_by: string | null
          enabled: boolean
          id: string
          kind: string
          org_id: string
          severity: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          enabled?: boolean
          id?: string
          kind: string
          org_id: string
          severity?: string
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          enabled?: boolean
          id?: string
          kind?: string
          org_id?: string
          severity?: string
        }
        Relationships: [
          {
            foreignKeyName: "verifier_org_rules_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      verifier_rulebooks: {
        Row: {
          created_at: string
          snapshot: NonNullable<Json>
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          snapshot: NonNullable<Json>
          user_id: string
          version: number
        }
        Update: {
          created_at?: string
          snapshot?: NonNullable<Json>
          user_id?: string
          version?: number
        }
        Relationships: []
      }
      verifier_rules: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          enabled: boolean
          id: string
          kind: string
          severity: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          enabled?: boolean
          id?: string
          kind: string
          severity: string
          user_id: string
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          enabled?: boolean
          id?: string
          kind?: string
          severity?: string
          user_id?: string
        }
        Relationships: []
      }
      verifier_suggestions: {
        Row: {
          count: number
          created_at: string
          id: string
          rule: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          count: number
          created_at?: string
          id?: string
          rule: string
          status?: string
          user_id: string
        }
        Update: {
          count?: number
          created_at?: string
          id?: string
          rule?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      workspace_agent_runs: {
        Row: {
          action: string
          agent_task_id: string | null
          ai_steps: number
          approval_id: string | null
          channel_id: string
          created_at: string
          finished_at: string | null
          id: string
          intent: string
          mission_id: string | null
          org_id: string
          outcome: string | null
          reply_message_id: string | null
          result_doc_id: string | null
          result_task_id: string | null
          root_message_id: string
          status: string
          summoner_id: string
          tokens_in: number | null
          tokens_out: number | null
          trigger_message_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          agent_task_id?: string | null
          ai_steps?: number
          approval_id?: string | null
          channel_id: string
          created_at?: string
          finished_at?: string | null
          id?: string
          intent: string
          mission_id?: string | null
          org_id: string
          outcome?: string | null
          reply_message_id?: string | null
          result_doc_id?: string | null
          result_task_id?: string | null
          root_message_id: string
          status?: string
          summoner_id: string
          tokens_in?: number | null
          tokens_out?: number | null
          trigger_message_id: string
        }
        Update: {
          action?: string
          agent_task_id?: string | null
          ai_steps?: number
          approval_id?: string | null
          channel_id?: string
          created_at?: string
          finished_at?: string | null
          id?: string
          intent?: string
          mission_id?: string | null
          org_id?: string
          outcome?: string | null
          reply_message_id?: string | null
          result_doc_id?: string | null
          result_task_id?: string | null
          root_message_id?: string
          status?: string
          summoner_id?: string
          tokens_in?: number | null
          tokens_out?: number | null
          trigger_message_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_agent_runs_agent_task_id_fkey"
            columns: ["agent_task_id"]
            isOneToOne: false
            referencedRelation: "agent_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_agent_runs_approval_id_fkey"
            columns: ["approval_id"]
            isOneToOne: false
            referencedRelation: "agent_action_approvals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_agent_runs_channel_id_org_id_fkey"
            columns: ["channel_id", "org_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id", "org_id"]
          },
          {
            foreignKeyName: "workspace_agent_runs_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "agent_missions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_agent_runs_reply_message_id_fkey"
            columns: ["reply_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_agent_runs_result_doc_id_fkey"
            columns: ["result_doc_id"]
            isOneToOne: false
            referencedRelation: "space_docs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_agent_runs_result_task_id_fkey"
            columns: ["result_task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_agent_runs_root_message_id_fkey"
            columns: ["root_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_agent_runs_trigger_message_id_fkey"
            columns: ["trigger_message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_brief_log: {
        Row: {
          brief_date: string
          created_at: string
          message_id: string | null
          org_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brief_date: string
          created_at?: string
          message_id?: string | null
          org_id: string
          user_id: string
        }
        Update: {
          brief_date?: string
          created_at?: string
          message_id?: string | null
          org_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_brief_log_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "orgs"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_profiles: {
        Row: {
          avatar_path: string | null
          avatar_updated_at: string | null
          display_name: string | null
          status_emoji: string | null
          status_expires_at: string | null
          status_text: string | null
          timezone: string
          title: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avatar_path?: string | null
          avatar_updated_at?: string | null
          display_name?: string | null
          status_emoji?: string | null
          status_expires_at?: string | null
          status_text?: string | null
          timezone?: string
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          avatar_path?: string | null
          avatar_updated_at?: string | null
          display_name?: string | null
          status_emoji?: string | null
          status_expires_at?: string | null
          status_text?: string | null
          timezone?: string
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_workspace_invite: { Args: { _token: string }; Returns: string }
      acquire_agent_lease: {
        Args: { _key: string; _seconds: number; _token: string }
        Returns: boolean
      }
      agency_client_cards: { Args: Record<PropertyKey, never>; Returns: Json }
      agency_domain_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      agency_overview: { Args: { _org: string }; Returns: Json }
      agency_overview_as: {
        Args: { _org: string; _viewer: string }
        Returns: Json
      }
      agency_playbook_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      agency_sla_cards: { Args: { _org: string }; Returns: Json }
      agency_sla_cards_as: {
        Args: { _org: string; _viewer: string }
        Returns: Json
      }
      agency_sla_cards_for: {
        Args: { _org: string; _viewer: string }
        Returns: Json
      }
      agent_assign_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      agent_task_command: {
        Args: { _action: string; _assignment: string; _data: Json }
        Returns: Json
      }
      audit_org_export: {
        Args: { _count: number; _org: string }
        Returns: boolean
      }
      channel_access: { Args: { _channel: string }; Returns: boolean }
      channel_role: { Args: { _channel: string }; Returns: string }
      chat_command: { Args: { _action: string; _data: Json }; Returns: Json }
      chat_guest_space: {
        Args: { _org: string; _space: string; _user: string }
        Returns: boolean
      }
      chat_heartbeat: {
        Args: { _channel: string; _typing: boolean }
        Returns: undefined
      }
      chat_list_channels: { Args: { _org: string }; Returns: Json }
      chat_moderator: { Args: { _channel: string }; Returns: boolean }
      chat_storage_access: { Args: { _path: string }; Returns: boolean }
      chat_storage_delete: { Args: { _path: string }; Returns: boolean }
      chat_storage_upload: { Args: { _path: string }; Returns: boolean }
      claim_routine_run: {
        Args: {
          _day: string
          _depth: number
          _key: string
          _prospect: string
          _routine: string
          _tz: string
        }
        Returns: string
      }
      claim_verifier_ai: {
        Args: { _hash: string; _source: string; _user: string }
        Returns: boolean
      }
      client_approval_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      client_guardrail_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      client_portal_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      client_report_build: {
        Args: {
          _actor: string
          _end: string
          _highlights: string
          _key?: string
          _kind: string
          _meetings: boolean
          _org: string
          _space: string
          _start: string
        }
        Returns: string
      }
      client_report_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      client_sender_identity_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      client_sla_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      connect_command: { Args: { _action: string; _data: Json }; Returns: Json }
      consume_rate_limit: {
        Args: {
          _action: string
          _limit: number
          _subject: string
          _window_seconds: number
        }
        Returns: Json
      }
      consume_rate_limit_at: {
        Args: {
          _action: string
          _at: string
          _limit: number
          _subject: string
          _window_seconds: number
        }
        Returns: Json
      }
      create_workspace_invite: {
        Args: {
          _email: string
          _org: string
          _role: string
          _spaces: string[]
          _token: string
        }
        Returns: string
      }
      create_workspace_org: { Args: { _name: string }; Returns: string }
      create_workspace_space: {
        Args: { _kind: string; _name: string; _org: string }
        Returns: string
      }
      doc_access: { Args: { _doc: string }; Returns: boolean }
      doc_after_write: {
        Args: { _actor: string; _doc: string; _force: boolean; _kind: string }
        Returns: number
      }
      doc_backfill_legacy: { Args: Record<PropertyKey, never>; Returns: number }
      doc_body_text: { Args: { _body: Json }; Returns: string }
      doc_chain_visible: { Args: { _doc: string }; Returns: boolean }
      doc_check_node: {
        Args: { _depth: number; _n: Json; _org: string; _space: string }
        Returns: number
      }
      doc_command: { Args: { _action: string; _data: Json }; Returns: Json }
      doc_node_ids: { Args: { _body: Json; _type: string }; Returns: string[] }
      doc_storage_read: { Args: { _path: string }; Returns: boolean }
      doc_storage_upload: { Args: { _path: string }; Returns: boolean }
      doc_validate_body: {
        Args: { _body: Json; _org: string; _space: string }
        Returns: undefined
      }
      finish_routine_failure: { Args: { _routine: string }; Returns: undefined }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hubspot_client_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      inbox_command: { Args: { _action: string; _data: Json }; Returns: Json }
      inbox_due_reminders: { Args: { _limit?: number }; Returns: number }
      inbox_notify: {
        Args: {
          _actor: string
          _key: string
          _kind: string
          _org: string
          _space: string
          _subject: string
          _type: string
          _user: string
        }
        Returns: boolean
      }
      inbox_quiet: { Args: { _user: string }; Returns: boolean }
      inbox_user_can_read: {
        Args: { _id: string; _type: string; _user: string }
        Returns: boolean
      }
      inbox_visible: { Args: { _id: string; _type: string }; Returns: boolean }
      join_org_by_email_domain: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      knowledge_ids_valid: { Args: { _ids: string[] }; Returns: boolean }
      knowledge_reserve_org_source: {
        Args: {
          _actor: string
          _bytes: number
          _kind: string
          _max_bytes: number
          _max_sources: number
          _mime: string
          _org: string
          _pending: Json
          _space: string
          _status: string
          _title: string
          _url: string
        }
        Returns: string
      }
      knowledge_reserve_source: {
        Args: {
          _bytes: number
          _kind: string
          _max_bytes: number
          _max_sources: number
          _mime: string
          _title: string
          _url: string
          _user: string
          _workspace: string
        }
        Returns: string
      }
      knowledge_search: {
        Args: { _limit?: number; _q: string; _workspace: string }
        Returns: {
          chunk_position: number
          chunk_text: string
          id: string
          method: string
          score: number
          source_id: string
          workspace_id: string
        }[]
      }
      knowledge_search_org: {
        Args: { _limit?: number; _org: string; _q: string; _space: string }
        Returns: {
          chunk_position: number
          chunk_text: string
          id: string
          method: string
          score: number
          source_id: string
          space_id: string
        }[]
      }
      org_api_key_authenticate: { Args: { _hash: string }; Returns: Json }
      org_domain_join: {
        Args: { _email: string; _methods: Json; _user: string }
        Returns: Json
      }
      org_knowledge_admin: { Args: { _org: string }; Returns: boolean }
      org_knowledge_file_readable: { Args: { _name: string }; Returns: boolean }
      org_knowledge_readable: {
        Args: { _org: string; _space: string }
        Returns: boolean
      }
      org_mfa_required: { Args: { _org: string }; Returns: boolean }
      org_mfa_satisfied: { Args: { _org: string }; Returns: boolean }
      org_retention_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      org_security_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      org_sso_command: { Args: { _action: string; _data: Json }; Returns: Json }
      org_sso_required: { Args: { _org: string }; Returns: boolean }
      org_sso_satisfied: { Args: { _org: string }; Returns: boolean }
      portal_internal_access: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      portal_request_status: { Args: { _id: string }; Returns: undefined }
      portal_space_readable: {
        Args: { _org: string; _space: string }
        Returns: boolean
      }
      profile_avatar_readable: { Args: { _path: string }; Returns: boolean }
      profile_command: { Args: { _action: string; _data: Json }; Returns: Json }
      prospect_assign_command: {
        Args: {
          _assignees: string[]
          _ids: string[]
          _org: string
          _space: string
        }
        Returns: Json
      }
      prospect_bulk_move_client: {
        Args: { _actor: string; _id: string; _org: string; _space: string }
        Returns: undefined
      }
      prospect_bulk_move_personal: {
        Args: { _actor: string; _id: string }
        Returns: undefined
      }
      prospect_domain_key: { Args: { _value: string }; Returns: string }
      prospect_duplicate_candidates: {
        Args: { _org: string; _space: string }
        Returns: Json
      }
      prospect_filter_counts: {
        Args: {
          _activity_after: string
          _activity_before: string
          _has_contact: boolean
          _industry: string
          _max_score: number
          _min_score: number
          _org: string
          _priority: string
          _q: string
          _space: string
          _stage: string
          _starred: boolean
        }
        Returns: Json
      }
      prospect_filter_counts_v2: {
        Args: {
          _activity_after: string
          _activity_before: string
          _assignee: string
          _has_contact: boolean
          _industry: string
          _max_score: number
          _min_score: number
          _no_reply_before: string
          _not_contacted: boolean
          _org: string
          _priority: string
          _q: string
          _space: string
          _stage: string
          _starred: boolean
        }
        Returns: Json
      }
      prospect_filter_counts_v3: {
        Args: {
          _activity_after: string
          _activity_before: string
          _assignee: string
          _custom: Json
          _has_contact: boolean
          _industry: string
          _max_score: number
          _min_score: number
          _no_reply_before: string
          _not_contacted: boolean
          _org: string
          _priority: string
          _q: string
          _space: string
          _stage: string
          _starred: boolean
          _tags: string[]
        }
        Returns: Json
      }
      prospect_list_page: {
        Args: {
          _activity_after: string
          _activity_before: string
          _cursor_id: string
          _cursor_value: string
          _has_contact: boolean
          _industry: string
          _limit: number
          _max_score: number
          _min_score: number
          _org: string
          _priority: string
          _q: string
          _sort: string
          _space: string
          _stage: string
          _starred: boolean
        }
        Returns: Json
      }
      prospect_list_page_v2: {
        Args: {
          _activity_after: string
          _activity_before: string
          _assignee: string
          _cursor_id: string
          _cursor_value: string
          _has_contact: boolean
          _industry: string
          _limit: number
          _max_score: number
          _min_score: number
          _no_reply_before: string
          _not_contacted: boolean
          _org: string
          _priority: string
          _q: string
          _sort: string
          _space: string
          _stage: string
          _starred: boolean
        }
        Returns: Json
      }
      prospect_list_page_v3: {
        Args: {
          _activity_after: string
          _activity_before: string
          _assignee: string
          _cursor_id: string
          _cursor_value: string
          _custom: Json
          _has_contact: boolean
          _industry: string
          _limit: number
          _max_score: number
          _min_score: number
          _no_reply_before: string
          _not_contacted: boolean
          _org: string
          _priority: string
          _q: string
          _sort: string
          _space: string
          _stage: string
          _starred: boolean
          _tags: string[]
        }
        Returns: Json
      }
      prospect_merge: { Args: { _drop: string; _keep: string }; Returns: Json }
      prospect_name_city_key: {
        Args: { _city: string; _name: string }
        Returns: string
      }
      prospect_people_command: {
        Args: {
          _action: string
          _actor: string
          _data: Json
          _prospect: string
        }
        Returns: Json
      }
      queue_agency_usage_alerts: {
        Args: { _ledger_id: string }
        Returns: undefined
      }
      queue_org_telegram_alert: {
        Args: { _dedupe: string; _kind: string; _org: string; _target: string }
        Returns: undefined
      }
      read_report_link: { Args: { _hash: string }; Returns: Json }
      read_report_link_at: {
        Args: { _at: string; _hash: string }
        Returns: Json
      }
      redeem_org_telegram_link: {
        Args: { _chat: string; _hash: string; _username: string }
        Returns: string
      }
      redeem_telegram_link: {
        Args: { _chat: string; _hash: string; _username: string }
        Returns: string
      }
      research_save: {
        Args: {
          _actor: string
          _brief: Json
          _factors: Json
          _failures: Json
          _fit: number
          _mode: string
          _prospect: string
          _report: Json
          _timing: number
        }
        Returns: string
      }
      reserve_agency_usage: {
        Args: {
          _actor_id: string
          _key: string
          _kind: string
          _org_id: string
          _owner_id: string
          _period: string
          _pool_limit: number
          _ref?: string
          _space_id: string
          _tier: string
        }
        Returns: Json
      }
      reserve_agent_step: {
        Args: {
          _agent: string
          _daily: number
          _day: string
          _mission: string
          _monthly: number
          _user: string
        }
        Returns: string
      }
      reserve_usage: {
        Args: {
          _key: string
          _kind: string
          _limit: number
          _period: string
          _ref?: string
          _tier: string
          _user_id: string
        }
        Returns: Json
      }
      revoke_workspace_invite: { Args: { _id: string }; Returns: undefined }
      rover_house_space: { Args: { _org: string }; Returns: string }
      rover_move_set_scope: {
        Args: { _ids: string[]; _org: string; _owner: string; _space: string }
        Returns: undefined
      }
      rover_move_to_client: {
        Args: { _ids: string[]; _org: string; _space: string }
        Returns: Json
      }
      rover_move_to_personal: { Args: { _ids: string[] }; Returns: Json }
      rover_org_staff: { Args: { _org: string }; Returns: boolean }
      rover_scope_readable: {
        Args: { _org: string; _space: string }
        Returns: boolean
      }
      rover_scope_role: {
        Args: { _org: string; _space: string }
        Returns: string
      }
      run_org_retention: { Args: { _batch?: number }; Returns: Json }
      run_org_retention_scoped: {
        Args: { _batch: number; _only_org: string }
        Returns: Json
      }
      save_team_prospect: {
        Args: {
          _city: string
          _citykey: string
          _country: string
          _industry: string
          _key: string
          _mission: string
          _name: string
          _namekey: string
          _user: string
          _website: string
        }
        Returns: Json
      }
      search_rate_check: { Args: Record<PropertyKey, never>; Returns: boolean }
      set_channel_notify: {
        Args: { _channel: string; _notify: string }
        Returns: undefined
      }
      settle_usage: {
        Args: { _id: string; _reason?: string; _status: string }
        Returns: string
      }
      share_channel_allowed: {
        Args: { _channel: string; _user: string }
        Returns: boolean
      }
      share_post: {
        Args: {
          _event: string
          _extra: Json
          _key: string
          _prospect: string
          _user: string
        }
        Returns: string
      }
      suppression_assert_prospect: {
        Args: { _org: string; _prospect: string; _space: string; _user: string }
        Returns: undefined
      }
      suppression_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      suppression_match: {
        Args: {
          _domain: string
          _email: string
          _org: string
          _space: string
          _user: string
        }
        Returns: string
      }
      task_access: { Args: { _task: string }; Returns: boolean }
      wake_agent_runner: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      work_command: { Args: { _action: string; _data: Json }; Returns: Json }
      work_command_preflight: {
        Args: { _action: string; _data: Json }
        Returns: undefined
      }
      work_file_command: {
        Args: { _action: string; _data: Json }
        Returns: Json
      }
      work_init_space: { Args: { _space: string }; Returns: undefined }
      work_person_access: {
        Args: {
          _allow_guest?: boolean
          _org: string
          _space: string
          _user: string
        }
        Returns: boolean
      }
      work_storage_delete: { Args: { _path: string }; Returns: boolean }
      work_storage_read: { Args: { _path: string }; Returns: boolean }
      work_storage_upload: { Args: { _path: string }; Returns: boolean }
      workspace_access: {
        Args: { _org: string; _space: string }
        Returns: boolean
      }
      workspace_profile_visible: { Args: { _user: string }; Returns: boolean }
      workspace_role: { Args: { _org: string }; Returns: string }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
    },
  },
} as const
