import React from 'react';
import { Outlet } from "react-router-dom";

export default function SettingsLayout() {
  return (
    <div className="flex min-h-full min-w-0 flex-col">
      <Outlet />
    </div>
  );
}
