import { Settings } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function BusinessContactSettingsCard({ settings, onChange }) {
  const update = (field) => (event) => onChange(field, event.target.value);

  return (
    <Card className="bg-card">
      <CardHeader className="p-4 sm:p-6">
        <CardTitle className="flex items-center gap-2 text-lg font-semibold">
          <Settings className="h-5 w-5" />
          Public Business & Support Details
        </CardTitle>
        <CardDescription>
          Shown on the website, legal pages, emails, and Passenger App
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 p-4 pt-0 sm:p-6 sm:pt-0">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Platform Name" id="appName">
            <Input id="appName" value={settings.appName || ""} onChange={update("appName")} required />
          </Field>
          <Field label="Registered Business Name" id="registeredBusinessName">
            <Input
              id="registeredBusinessName"
              value={settings.registeredBusinessName || ""}
              onChange={update("registeredBusinessName")}
              required
            />
          </Field>
          <Field label="Support Email" id="supportEmail">
            <Input
              id="supportEmail"
              type="email"
              value={settings.supportEmail || ""}
              onChange={update("supportEmail")}
              required
            />
          </Field>
          <Field label="Support Phone" id="supportPhone">
            <Input
              id="supportPhone"
              value={settings.supportPhone || ""}
              onChange={update("supportPhone")}
              placeholder="+91-XXXXXXXXXX"
              required
            />
          </Field>
          <Field label="WhatsApp Support" id="supportWhatsApp">
            <Input
              id="supportWhatsApp"
              value={settings.supportWhatsApp || ""}
              onChange={update("supportWhatsApp")}
              placeholder="+91-XXXXXXXXXX"
              required
            />
          </Field>
          <Field label="Support Operating Hours" id="supportHours">
            <Input
              id="supportHours"
              value={settings.supportHours || ""}
              onChange={update("supportHours")}
              placeholder="Monday to Sunday, 24 hours"
              required
            />
          </Field>
          <Field label="Grievance Officer Name" id="grievanceOfficerName">
            <Input
              id="grievanceOfficerName"
              value={settings.grievanceOfficerName || ""}
              onChange={update("grievanceOfficerName")}
              required
            />
          </Field>
        </div>
        <Field label="Registered Business Address" id="registeredBusinessAddress">
          <Textarea
            id="registeredBusinessAddress"
            value={settings.registeredBusinessAddress || ""}
            onChange={update("registeredBusinessAddress")}
            className="min-h-24"
            required
          />
        </Field>
        <p className="text-xs text-muted-foreground">
          Saving these fields updates the public settings API used by every customer-facing surface.
        </p>
      </CardContent>
    </Card>
  );
}

function Field({ label, id, children }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
