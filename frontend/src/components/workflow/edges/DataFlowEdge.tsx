"use client";

import { memo, useState, useCallback } from "react";
import { useWorkflowStore } from "@/store/workflowStore";
import {
  BaseEdge,
  getBezierPath,
  type EdgeProps,
  type Edge,
} from "@xyflow/react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

export type DataFlowEdgeData = {
  /** Routing semantics of the connection, persisted on the step_connections row. */
  edgeType?: "success" | "error" | "condition";
  sourceLabel?: string;
  targetLabel?: string;
  lastOutput?: Record<string, unknown>;
  status?: "pending" | "success" | "error" | "running";
};

type DataFlowEdgeType = Edge<DataFlowEdgeData, "dataflow">;

type Props = EdgeProps<DataFlowEdgeType>;

function DataFlowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  data,
  source,
  target,
  selected,
}: Props) {
  const [tooltipVisible, setTooltipVisible] = useState(false);
  const [, setTooltipPos] = useState({ x: 0, y: 0 });
  const [contextOpen, setContextOpen] = useState(false);

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  // Determine color based on execution status
  const status = data?.status || "pending";
  const strokeColor =
    status === "success"
      ? "var(--color-ok)"
      : status === "error"
        ? "var(--color-brick)"
        : status === "running"
          ? "var(--color-ochre)"
          : "#52525b";

  const sourceLabel = data?.sourceLabel || source;
  const targetLabel = data?.targetLabel || target;

  const handleMouseEnter = useCallback(
    (event: React.MouseEvent) => {
      const rect = (event.currentTarget as SVGElement).getBoundingClientRect();
      setTooltipPos({
        x: event.clientX - rect.left,
        y: event.clientY - rect.top - 100,
      });
      setTooltipVisible(true);
    },
    []
  );

  const handleMouseLeave = useCallback(() => {
    if (!contextOpen) {
      setTooltipVisible(false);
    }
  }, [contextOpen]);

  const handleContextMenu = useCallback((event: React.MouseEvent) => {
    event.preventDefault();
    setContextOpen(true);
  }, []);

  const handleDelete = useCallback(() => {
    document.dispatchEvent(
      new CustomEvent("workflow:delete-edge", { detail: { edgeId: id } })
    );
    setContextOpen(false);
    setTooltipVisible(false);
  }, [id]);

  const retypeEdge = useWorkflowStore((state) => state.retypeEdge);

  const handleRetype = useCallback(
    (edgeType: string) => {
      retypeEdge(id, edgeType);
      setContextOpen(false);
      setTooltipVisible(false);
    },
    [id, retypeEdge]
  );

  const handleViewData = useCallback(() => {
    document.dispatchEvent(
      new CustomEvent("workflow:view-edge-data", {
        detail: { edgeId: id, data: data },
      })
    );
    setContextOpen(false);
    setTooltipVisible(false);
  }, [id, data]);

  // Arrow marker ID unique to this edge
  const arrowId = `arrow-${id.replace(/[^a-zA-Z0-9]/g, "_")}`;

  return (
    <>
      {/* Invisible wider path for easier hover/click detection */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={20}
        className="react-flow__edge-interaction"
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={() => setContextOpen(true)}
        onContextMenu={handleContextMenu}
      />

      {/* Dashed background line */}
      <BaseEdge
        path={edgePath}
        style={{
          stroke: strokeColor,
          strokeWidth: 2,
          strokeDasharray: "6 4",
          opacity: 0.5,
          ...style,
        }}
      />

      {/* Animated dots moving along the path */}
      <g>
        <circle r="3" fill={strokeColor} className="dataflow-dot">
          <animateMotion
            dur="1.5s"
            repeatCount="indefinite"
            path={edgePath}
          />
        </circle>
        <circle
          r="3"
          fill={strokeColor}
          className="dataflow-dot"
          style={{ animationDelay: "-0.5s" }}
        >
          <animateMotion
            dur="1.5s"
            repeatCount="indefinite"
            path={edgePath}
            begin="-0.5s"
          />
        </circle>
        <circle
          r="3"
          fill={strokeColor}
          className="dataflow-dot"
          style={{ animationDelay: "-1s" }}
        >
          <animateMotion
            dur="1.5s"
            repeatCount="indefinite"
            path={edgePath}
            begin="-1s"
          />
        </circle>
      </g>

      {/* Invisible arrow head — we use BaseEdge for rendering the marker */}
      <defs>
        <marker
          id={arrowId}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill={strokeColor} />
        </marker>
      </defs>

      {/* Transparent edge just for the arrow marker */}
      <BaseEdge
        path={edgePath}
        style={{
          stroke: strokeColor,
          strokeWidth: 2,
          fill: "none",
          markerEnd: `url(#${arrowId})`,
          opacity: 0,
          pointerEvents: "none",
        }}
      />

      {/* Hover Tooltip */}
      {tooltipVisible && (
        <foreignObject
          x={labelX - 100}
          y={labelY - 80}
          width={200}
          height={70}
          className="overflow-visible"
          style={{ pointerEvents: "none" }}
        >
          <div className="bg-surface rounded-md border border-rule p-3 text-xs">
            <div className="font-semibold text-paper mb-1 truncate">
              {sourceLabel} → {targetLabel}
            </div>
            <div className="text-muted space-y-0.5">
              <span>Status: </span>
              <span
                className={
                  status === "success"
                    ? "text-ok font-medium"
                    : status === "error"
                      ? "text-brick font-medium"
                      : "text-ochre font-medium"
                }
              >
                {status === "running"
                  ? "Running..."
                  : status === "success"
                    ? "Success"
                    : status === "error"
                      ? "Error"
                      : "Pending"}
              </span>
            </div>
            {data?.lastOutput && (
              <div className="mt-1 text-faint truncate">
                Data: {JSON.stringify(data.lastOutput).slice(0, 40)}...
              </div>
            )}
          </div>
        </foreignObject>
      )}

      {/* Edge Context Menu — rendered via DropdownMenu */}
      <DropdownMenu open={contextOpen} onOpenChange={setContextOpen}>
        <DropdownMenuTrigger asChild>
          {/* A handle appears on the edge once it is selected: the click the
              canvas already accepted now opens something instead of nothing. */}
          <g
            role="button"
            aria-label="Options de la connexion"
            // .react-flow__edges sets pointer-events: none and only the edge
            // paths switch it back on — without this the handle is under the
            // line's own hit area and never receives the click.
            style={{ cursor: "pointer", pointerEvents: "all" }}
            onClick={() => setContextOpen(true)}
            onContextMenu={handleContextMenu}
          >
            <rect
              x={labelX - 40}
              y={labelY - 12}
              width={80}
              height={24}
              fill="transparent"
            />
            <circle
              cx={labelX}
              cy={labelY}
              r={11}
              fill="#18181b"
              stroke={selected || contextOpen ? strokeColor : "#3f3f46"}
              strokeWidth={1.5}
              className={selected || contextOpen ? "opacity-100" : "opacity-40"}
            />
            {[-4, 0, 4].map((dx) => (
              <circle key={dx} cx={labelX + dx} cy={labelY} r={1.4} fill="#a1a1aa" />
            ))}
          </g>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          side="top"
          sideOffset={4}
          className="bg-surface border-rule min-w-[160px]"
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <DropdownMenuItem
            className="text-paper focus:bg-raised cursor-pointer"
            onClick={handleDelete}
          >
            Supprimer la connexion
          </DropdownMenuItem>
          <DropdownMenuSeparator className="bg-rule" />
          {(
            [
              ["success", "Succès"],
              ["error", "Erreur"],
              ["condition", "Condition"],
            ] as const
          ).map(([value, label]) => (
            <DropdownMenuItem
              key={value}
              className="text-paper focus:bg-raised cursor-pointer"
              onClick={() => handleRetype(value)}
            >
              <span className="w-3 text-ok">{data?.edgeType === value ? "✓" : ""}</span>
              {label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator className="bg-rule" />
          <DropdownMenuItem
            className="text-paper focus:bg-raised cursor-pointer"
            onClick={handleViewData}
          >
            Voir les données
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

export default memo(DataFlowEdge);
