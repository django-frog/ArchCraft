import { parseCidr } from './cidrValidator';
import type { NaclRule, SecurityGroup, SecurityRule } from '../types/architecture';

/** Pure packet-trace helpers: stateless NACL evaluation and stateful Security Group checks. */

export type Proto = 'TCP' | 'UDP';

export function parsePorts(range: string): Array<[number, number]> {
  const text = String(range ?? '').trim().toUpperCase();
  if (text === '' || text === 'ALL' || text === '*') return [[0, 65535]];
  const out: Array<[number, number]> = [];
  for (const part of text.split(',')) {
    const [lo, hi] = part.split('-').map((v) => v.trim());
    if (!/^\d+$/.test(lo ?? '')) continue;
    out.push([Number(lo), /^\d+$/.test(hi ?? '') ? Number(hi) : Number(lo)]);
  }
  return out;
}

export const portIn = (range: string, port: number) => parsePorts(range).some(([lo, hi]) => port >= lo && port <= hi);

const ipValue = (ip: string): number | null => {
  const m = ip.trim().match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)(?:\/32)?$/);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.some((p) => p > 255) ? null : ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
};

/** True when a single address is inside the CIDR. */
export function cidrContainsIp(cidr: string, ip: string): boolean {
  const addr = ipValue(ip);
  const block = parseCidr(cidr);
  return addr != null && block != null && addr >= block.networkValue && addr <= block.broadcastValue;
}

export const isOpenToWorld = (cidr: string) => parseCidr(cidr)?.prefix === 0;

export interface NaclDecision { allowed: boolean; rule: NaclRule | null; number: number | null }

/** Rules in evaluation order for one direction. Unnumbered rules take 100, 200, ... in list order. */
export function orderedNaclRules(rules: NaclRule[], direction: 'inbound' | 'outbound') {
  return rules
    .map((rule, index) => ({ rule, number: Number.isFinite(rule.ruleNumber) ? (rule.ruleNumber as number) : (index + 1) * 100, index }))
    .filter((r) => r.rule.direction === direction)
    .sort((a, b) => a.number - b.number || a.index - b.index);
}

/** First matching rule wins; no match means the implicit "*" rule denies. NACLs keep no connection state. */
export function evaluateNacl(rules: NaclRule[], direction: 'inbound' | 'outbound', proto: Proto, port: number, peerIp: string): NaclDecision {
  for (const { rule, number } of orderedNaclRules(rules, direction)) {
    const protocolOk = rule.protocol === 'ALL' || rule.protocol === 'TCP/UDP' || rule.protocol === proto;
    if (protocolOk && portIn(rule.portRange, port) && cidrContainsIp(rule.cidr, peerIp)) {
      return { allowed: rule.action === 'ALLOW', rule, number };
    }
  }
  return { allowed: false, rule: null, number: null };
}

export const describeNaclRule = (rule: NaclRule, number: number | null) =>
  `rule ${number ?? '?'} (${rule.action} ${rule.protocol} ${rule.portRange} ${rule.direction === 'inbound' ? 'from' : 'to'} ${rule.cidr})`;

/** Security Groups only allow: traffic is permitted when any rule of any attached group matches. */
export function sgAllowsInbound(groups: SecurityGroup[], proto: Proto, port: number, sourceIp: string): SecurityRule | null {
  for (const group of groups) {
    for (const rule of group.rules) {
      if (rule.direction !== 'inbound' || rule.sourceSecurityGroupId) continue;
      const protocolOk = rule.protocol === 'ALL' || rule.protocol === proto;
      if (protocolOk && portIn(rule.portRange, port) && cidrContainsIp(rule.sourceOrDest, sourceIp)) return rule;
    }
  }
  return null;
}
