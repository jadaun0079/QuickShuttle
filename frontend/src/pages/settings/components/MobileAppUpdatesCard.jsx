import { Smartphone } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

const APP_SECTIONS = [
  {
    key: "passenger",
    title: "Passenger app",
    versionField: "latestPassengerAppVersion",
    enabledField: "passengerSoftUpdateEnabled",
    androidUrlField: "passengerAndroidStoreUrl",
    iosUrlField: "passengerIosStoreUrl",
    titleField: "passengerUpdateTitle",
    messageField: "passengerUpdateMessage",
    iosRequired: true,
  },
  {
    key: "driver",
    title: "Driver app",
    versionField: "latestDriverAppVersion",
    enabledField: "driverSoftUpdateEnabled",
    androidUrlField: "driverAndroidStoreUrl",
    iosUrlField: "driverIosStoreUrl",
    titleField: "driverUpdateTitle",
    messageField: "driverUpdateMessage",
    iosRequired: false,
  },
];

export function MobileAppUpdatesCard({ settings, onChange }) {
  return (
    <Card className="bg-card md:col-span-2">
      <CardHeader className="p-4 sm:p-6">
        <CardTitle className="flex items-center gap-2 text-lg font-semibold">
          <Smartphone className="h-5 w-5" />
          Mobile App Updates
        </CardTitle>
        <CardDescription>
          Enable the prompt only after the matching version is live in its store
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 p-4 pt-0 sm:gap-6 sm:p-6 sm:pt-0 lg:grid-cols-2">
        {APP_SECTIONS.map((app) => (
          <AppUpdateSection
            key={app.key}
            app={app}
            settings={settings}
            onChange={onChange}
          />
        ))}
      </CardContent>
    </Card>
  );
}

function AppUpdateSection({ app, settings, onChange }) {
  const updateText = (field) => (event) => onChange(field, event.target.value);

  return (
    <section className="space-y-4 rounded-xl border p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="font-semibold">{app.title}</h3>
          <p className="text-xs text-muted-foreground">Dismissible update reminder</p>
        </div>
        <Switch
          checked={Boolean(settings[app.enabledField])}
          onCheckedChange={(checked) => onChange(app.enabledField, checked)}
          aria-label={`Enable ${app.title} soft update`}
        />
      </div>

      <Field id={app.versionField} label="Latest live version">
        <Input
          id={app.versionField}
          value={settings[app.versionField] || ""}
          onChange={updateText(app.versionField)}
          placeholder="1.0.5"
          pattern="[0-9]+[.][0-9]+[.][0-9]+"
          title="Use x.y.z format, for example 1.0.5"
          required
        />
      </Field>

      <Field id={app.androidUrlField} label="Android store URL">
        <Input
          id={app.androidUrlField}
          type="url"
          value={settings[app.androidUrlField] || ""}
          onChange={updateText(app.androidUrlField)}
          required
        />
      </Field>

      <Field
        id={app.iosUrlField}
        label={`iOS store URL${app.iosRequired ? "" : " (optional until live)"}`}
      >
        <Input
          id={app.iosUrlField}
          type="url"
          value={settings[app.iosUrlField] || ""}
          onChange={updateText(app.iosUrlField)}
          placeholder={app.iosRequired ? "https://apps.apple.com/..." : "Add when live"}
          required={app.iosRequired}
        />
      </Field>

      <Field id={app.titleField} label="Popup title">
        <Input
          id={app.titleField}
          value={settings[app.titleField] || ""}
          onChange={updateText(app.titleField)}
          maxLength={80}
          required
        />
      </Field>

      <Field id={app.messageField} label="Popup message">
        <Textarea
          id={app.messageField}
          value={settings[app.messageField] || ""}
          onChange={updateText(app.messageField)}
          maxLength={240}
          className="min-h-24"
          required
        />
      </Field>
    </section>
  );
}

function Field({ id, label, children }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
