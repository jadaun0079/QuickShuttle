import { MessageCircle, PhoneCall, Siren } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";

const CHANNELS = [
  {
    value: "CALL",
    title: "Admin call",
    description: "Use the existing MSG91 voice-call escalation flow.",
    Icon: PhoneCall,
  },
  {
    value: "WHATSAPP",
    title: "Admin WhatsApp",
    description: "Send driver, bus, timing, route, and reason by WhatsApp.",
    Icon: MessageCircle,
  },
];

export function DutyEscalationSettingsCard({ value, onChange }) {
  return (
    <Card className="bg-card">
      <CardHeader className="p-4 sm:p-6">
        <CardTitle className="flex items-center gap-2 text-lg font-semibold">
          <Siren className="h-5 w-5" />
          Driver Duty Escalation
        </CardTitle>
        <CardDescription>
          Choose how the admin is alerted when a driver is offline or misses duty alerts
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0 sm:p-6 sm:pt-0">
        {CHANNELS.map(({ value: channel, title, description, Icon }) => (
          <label
            key={channel}
            htmlFor={`duty-escalation-${channel.toLowerCase()}`}
            className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/50 sm:p-4"
          >
            <Checkbox
              id={`duty-escalation-${channel.toLowerCase()}`}
              checked={value === channel}
              onCheckedChange={() => onChange(channel)}
              aria-label={title}
              className="mt-0.5"
            />
            <span className="flex min-w-0 flex-1 gap-3">
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{title}</span>
                <span className="block text-xs text-muted-foreground">{description}</span>
              </span>
            </span>
          </label>
        ))}
        <p className="text-xs text-muted-foreground">
          Only one escalation channel can be active at a time.
        </p>
      </CardContent>
    </Card>
  );
}
