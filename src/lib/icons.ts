import {
  Activity, Archive, Bell, Book, BookOpen, Bookmark, Bot, Box, Boxes, Braces, Brain, Bug,
  Calendar, Camera, ChartLine, CircleCheck, CirclePlay, CircleQuestionMark, CircleStop, CircleX,
  Clipboard, Clock, CloudDownload, Code, Coffee, Container, Copy, Cpu, Database, Download,
  Eraser, ExternalLink, Eye, File, FileCode, FileDiff, FileText, Files, Flag, Flame,
  FlaskConical, Folder, FolderGit2, FolderOpen, FolderTree, Gauge, GitBranch, GitCommitHorizontal,
  GitCompare, GitFork, GitMerge, GitPullRequest, Globe, Hammer, HardDrive, Hash, Heart, History,
  House, Image, Info, Key, Laptop, Layers, LayoutGrid, Leaf, Lightbulb, Link, List, ListChecks,
  Lock, LockOpen, Mail, MapPin, MemoryStick, MessageSquare, Monitor, Music, Network, NotebookPen,
  Package, Palette, Pencil, Play, Plug, Power, Printer, Puzzle, RefreshCw, Repeat, Rocket,
  RotateCcw, Save, Scissors, ScrollText, Search, Server, Settings, Shield, Sparkles,
  SquareTerminal, Star, Table, Tag, Terminal, TestTube, Timer, Trash2, TriangleAlert, Upload,
  User, Users, Video, WandSparkles, Wifi, Wrench, Zap,
  type LucideIcon,
} from "lucide-react";

/**
 * The icons a command can use. Settings store only a name from this list, so a
 * settings file can never supply markup, and unused icons stay out of the app.
 */
const icons = {
  Activity, Archive, Bell, Book, BookOpen, Bookmark, Bot, Box, Boxes, Braces, Brain, Bug,
  Calendar, Camera, ChartLine, CircleCheck, CirclePlay, CircleQuestionMark, CircleStop, CircleX,
  Clipboard, Clock, CloudDownload, Code, Coffee, Container, Copy, Cpu, Database, Download,
  Eraser, ExternalLink, Eye, File, FileCode, FileDiff, FileText, Files, Flag, Flame,
  FlaskConical, Folder, FolderGit2, FolderOpen, FolderTree, Gauge, GitBranch, GitCommitHorizontal,
  GitCompare, GitFork, GitMerge, GitPullRequest, Globe, Hammer, HardDrive, Hash, Heart, History,
  House, Image, Info, Key, Laptop, Layers, LayoutGrid, Leaf, Lightbulb, Link, List, ListChecks,
  Lock, LockOpen, Mail, MapPin, MemoryStick, MessageSquare, Monitor, Music, Network, NotebookPen,
  Package, Palette, Pencil, Play, Plug, Power, Printer, Puzzle, RefreshCw, Repeat, Rocket,
  RotateCcw, Save, Scissors, ScrollText, Search, Server, Settings, Shield, Sparkles,
  SquareTerminal, Star, Table, Tag, Terminal, TestTube, Timer, Trash2, TriangleAlert, Upload,
  User, Users, Video, WandSparkles, Wifi, Wrench, Zap,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof icons;

export const iconNames = Object.keys(icons) as IconName[];

export function isIconName(value: unknown): value is IconName {
  return typeof value === "string" && Object.hasOwn(icons, value);
}

export function getIcon(name: IconName): LucideIcon {
  return icons[name];
}

/** "GitCommitHorizontal" becomes "Git commit horizontal". */
export function iconLabel(name: IconName): string {
  const words = name.replace(/(?<=[a-z])(?=[A-Z0-9])/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function searchIcons(query: string): IconName[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return iconNames.filter((name) => {
    const label = iconLabel(name).toLowerCase();
    return words.every((word) => label.includes(word) || name.toLowerCase().includes(word));
  });
}
