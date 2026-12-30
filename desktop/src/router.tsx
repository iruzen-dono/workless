import { createHashRouter } from "react-router-dom";
import { Shell } from "./components/Shell";
import { RequireAuth } from "./components/RequireAuth";
import Login from "./pages/Login";
import Cockpit from "./pages/Cockpit";
import Runs from "./pages/Runs";
import RunDetail from "./pages/RunDetail";
import Workflows from "./pages/Workflows";
import WorkflowDetail from "./pages/WorkflowDetail";
import Builder from "./pages/Builder";
import Approvals from "./pages/Approvals";
import Schedules from "./pages/Schedules";
import Queue from "./pages/Queue";
import Analytics from "./pages/Analytics";
import Integrations from "./pages/Integrations";
import Keys from "./pages/Keys";
import Team from "./pages/Team";
import Assistant from "./pages/Assistant";
import Settings from "./pages/Settings";

// Hash routing: the app is loaded from tauri://localhost and has no server to
// rewrite paths; a hash keeps a reload on the same screen.
export const router = createHashRouter([
  { path: "/login", element: <Login /> },
  {
    path: "/",
    element: (
      <RequireAuth>
        <Shell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Cockpit /> },
      { path: "workflows", element: <Workflows /> },
      { path: "workflows/:id", element: <WorkflowDetail /> },
      { path: "workflows/:id/build", element: <Builder /> },
      { path: "runs", element: <Runs /> },
      { path: "runs/:id", element: <RunDetail /> },
      { path: "approvals", element: <Approvals /> },
      { path: "assistant", element: <Assistant /> },
      { path: "schedules", element: <Schedules /> },
      { path: "queue", element: <Queue /> },
      { path: "analytics", element: <Analytics /> },
      { path: "integrations", element: <Integrations /> },
      { path: "keys", element: <Keys /> },
      { path: "team", element: <Team /> },
      { path: "settings", element: <Settings /> },
    ],
  },
]);
