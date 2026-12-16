import { z } from 'zod';

export const agentTaskSchema = z.object({
  agentId: z.string().min(1),
  intent: z.string().min(1),
  input: z.record(z.unknown()).default({}),
  requiresApproval: z.boolean().default(false)
});
export type AgentTask = z.infer<typeof agentTaskSchema>;

export interface AgentContract {
  id: string;
  name: string;
  allowedTools: string[];
  requiresHumanApprovalFor: string[];
}

export const AGENT_CONTRACTS: AgentContract[] = [
  { id:'PHONE-ASSIST', name:'KI-Telefonassistent', allowedTools:['create_call_record','create_call_summary','create_case_draft'], requiresHumanApprovalFor:['binding_appointment','order','invoice'] },
  { id:'DISPATCH-AGENT', name:'Dispositionsagent', allowedTools:['suggest_schedule','list_technicians'], requiresHumanApprovalFor:['dispatch_commit'] }
];

export function requiresApproval(agentId: string, action: string): boolean {
  const c = AGENT_CONTRACTS.find(a=>a.id===agentId);
  return !c || !c.allowedTools.includes(action) || c.requiresHumanApprovalFor.includes(action);
}

