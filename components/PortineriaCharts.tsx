"use client";

import {
    Bar,
    BarChart,
    CartesianGrid,
    Legend,
    Line,
    LineChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";

// Series differ by line style as well as colour: ink solid, green dashed.
// Loaded via next/dynamic from the portineria page so recharts (and its D3
// dependencies) stay out of the route's critical-path bundle.

export interface WeeklyTrendPoint { week: string; clicks: number; sessions: number }
export interface ChannelMixPoint { channel: string; clicks: number; sessions: number }

export default function PortineriaCharts({
    weeklyTrend,
    channelMix,
    chartBoxClassName,
}: {
    weeklyTrend: WeeklyTrendPoint[];
    channelMix: ChannelMixPoint[];
    chartBoxClassName: string;
}) {
    return (
        <>
            <div className={chartBoxClassName}>
                <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                    <LineChart data={weeklyTrend}>
                        <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
                        <XAxis dataKey="week" tick={{ fontSize: 14 }} />
                        <YAxis tick={{ fontSize: 14 }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 14 }} />
                        <Line
                            type="monotone"
                            dataKey="clicks"
                            stroke="var(--ink)"
                            strokeWidth={2}
                            name="Clic"
                        />
                        <Line
                            type="monotone"
                            dataKey="sessions"
                            stroke="var(--leaf)"
                            strokeWidth={2}
                            strokeDasharray="6 4"
                            name="Sessioni"
                        />
                    </LineChart>
                </ResponsiveContainer>
            </div>
            <div className={chartBoxClassName}>
                <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                    <BarChart data={channelMix}>
                        <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
                        <XAxis dataKey="channel" tick={{ fontSize: 14 }} />
                        <YAxis tick={{ fontSize: 14 }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 14 }} />
                        <Bar dataKey="clicks" fill="var(--ink)" name="Clic" />
                        <Bar dataKey="sessions" fill="var(--leaf)" name="Sessioni" />
                    </BarChart>
                </ResponsiveContainer>
            </div>
        </>
    );
}
