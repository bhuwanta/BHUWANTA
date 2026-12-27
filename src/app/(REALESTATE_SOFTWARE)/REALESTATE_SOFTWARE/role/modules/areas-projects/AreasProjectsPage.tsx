"use client";

import React, { useState, useEffect } from "react";
import {
  Plus,
  Loader2,
  MapPin,
  Building2,
  AlertCircle,
  X,
  CheckCircle2,
  FileText,
  Download,
  Trash2,
  Edit2,
  Filter,
  IndianRupee,
  Search,
  Users,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  createAreaAction,
  updateAreaAction,
  deleteAreaAction,
  createProjectAction,
  updateProjectAction,
  deleteProjectAction,
  getAreasAction,
  getProjectsAction,
  getDirectorsListAction,
  setProjectDirectorsAction,
  getDocumentsAction,
  uploadDocumentAction,
  deleteDocumentAction,
} from "@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/areas-projects/actions";
import {
  getSanityDocumentsAction,
  type SanityDocProject,
} from "@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/areas-projects/sanity-documents-actions";
import SearchableSelect from "@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/ui/components/SearchableSelect";
import MultiSelectFilter from "@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/ui/components/MultiSelectFilter";

const PROJECTS_PER_PAGE = 10;

type Message = { type: "success" | "error"; text: string } | null;

interface AreasProjectsPageProps {
  /** Only IT and Company (ceo) pass true (see requireManagePermission
   * in actions.ts, which enforces the same rule server-side regardless of
   * this prop — this only controls whether the create/edit/delete/upload
   * UI renders at all). Every other role gets a read-only browse view. */
  canManage?: boolean;
}

export default function AreasProjectsPage({
  canManage = false,
}: AreasProjectsPageProps) {
  const [activeTab, setActiveTab] = useState<"projects" | "documents">(
    "projects",
  );

  return (
    <div className="p-4 md:p-6 bg-[#f7f8fa] min-h-screen">
      <div className="max-w-7xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-[#0f1d33]">
            Areas & Projects
          </h1>
          <p className="text-[#5a6a82] mt-1">
            {canManage
              ? "Manage geographical areas, projects, pricing, Director assignments, and documents."
              : "Browse every geographical area and project company-wide, with pricing and documents."}
          </p>
        </div>

        <div className="flex items-center gap-2 bg-white p-1.5 rounded-xl border border-[#e8ecf2] shadow-sm w-fit max-w-full overflow-x-auto">
          <button
            onClick={() => setActiveTab("projects")}
            className={`px-4 py-2 rounded-lg text-sm font-bold transition-all whitespace-nowrap shrink-0 ${activeTab === "projects" ? "bg-[#1e3a5f] text-white shadow" : "text-[#5a6a82] hover:bg-[#f3f5f8]"}`}
          >
            Areas & Projects
          </button>
          <button
            onClick={() => setActiveTab("documents")}
            className={`px-4 py-2 rounded-lg text-sm font-bold transition-all whitespace-nowrap shrink-0 ${activeTab === "documents" ? "bg-[#1e3a5f] text-white shadow" : "text-[#5a6a82] hover:bg-[#f3f5f8]"}`}
          >
            Documents
          </button>
        </div>

        {activeTab === "projects" ? (
          <ProjectsTab canManage={canManage} />
        ) : (
          <SanityDocumentsTab />
        )}
      </div>
    </div>
  );
}

function ProjectsTab({ canManage }: { canManage: boolean }) {
  const [areas, setAreas] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [directors, setDirectors] = useState<any[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  const [isAreaModalOpen, setIsAreaModalOpen] = useState(false);
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);

  const [areaName, setAreaName] = useState("");
  const [projectName, setProjectName] = useState("");
  const [projectAreaId, setProjectAreaId] = useState("");
  const [projectLocation, setProjectLocation] = useState("");
  const [projectGoogleMapsUrl, setProjectGoogleMapsUrl] = useState("");
  const [basePrice, setBasePrice] = useState("");
  const [mrpDefault, setMrpDefault] = useState("");
  const [selectedDirectorIds, setSelectedDirectorIds] = useState<string[]>([]);

  // Directors dialog — per-project, opened from the Director(s) column.
  const [directorsProject, setDirectorsProject] = useState<any | null>(null);
  const [directorsDraft, setDirectorsDraft] = useState<string[]>([]);
  const [directorSearch, setDirectorSearch] = useState("");
  const [savingDirectors, setSavingDirectors] = useState(false);

  // Area filter: any number of area NAMES (MultiSelectFilter works on
  // labels); empty = every area.
  const [selectedAreaNames, setSelectedAreaNames] = useState<string[]>([]);
  const [isManageAreasOpen, setIsManageAreasOpen] = useState(false);
  // Bulk delete inside Manage Areas.
  const [areaDeleteIds, setAreaDeleteIds] = useState<Set<string>>(new Set());
  // Bulk delete on the projects table (managers only).
  const [projectDeleteIds, setProjectDeleteIds] = useState<Set<string>>(
    new Set(),
  );
  const [bulkDeletingProjects, setBulkDeletingProjects] = useState(false);
  const [bulkDeletingAreas, setBulkDeletingAreas] = useState(false);
  const [areaSearchQuery, setAreaSearchQuery] = useState("");
  const [projectSearchQuery, setProjectSearchQuery] = useState("");
  const [projectPage, setProjectPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  const fetchData = async () => {
    setLoadingData(true);
    const [areasRes, projectsRes, directorsRes] = await Promise.all([
      getAreasAction(),
      getProjectsAction(),
      getDirectorsListAction(),
    ]);
    if (areasRes.success) setAreas(areasRes.data);
    if (projectsRes.success) setProjects(projectsRes.data);
    if (directorsRes.success) setDirectors(directorsRes.data);
    setLoadingData(false);
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Sales roles aren't sent which Directors a project has.
  const showDirectors =
    canManage || projects.some((p) => p.s_director_projects);

  const resetProjectForm = () => {
    setProjectName("");
    setProjectAreaId("");
    setProjectLocation("");
    setProjectGoogleMapsUrl("");
    setBasePrice("");
    setMrpDefault("");
    setSelectedDirectorIds([]);
    setEditingProjectId(null);
  };

  const handleSubmitArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!areaName.trim()) return;
    setLoading(true);
    setMessage(null);
    const res = editingAreaId
      ? await updateAreaAction(editingAreaId, areaName.trim())
      : await createAreaAction(areaName.trim());
    if (res.success) {
      setMessage({ type: "success", text: res.message! });
      setAreaName("");
      setEditingAreaId(null);
      setIsAreaModalOpen(false);
      fetchData();
    } else {
      setMessage({ type: "error", text: res.error! });
    }
    setLoading(false);
  };

  const openEditArea = (area: any) => {
    setEditingAreaId(area.id);
    setAreaName(area.name);
    setMessage(null);
    setIsAreaModalOpen(true);
  };

  const handleDeleteArea = async (id: string, name: string) => {
    if (!window.confirm(`Delete area "${name}"? This cannot be undone.`))
      return;
    const res = await deleteAreaAction(id);
    if (res.success) {
      setSelectedAreaNames((prev) =>
        prev.filter((n) => n !== areas.find((a) => a.id === id)?.name),
      );
      fetchData();
    } else {
      alert(res.error);
    }
  };

  // One confirm for the whole batch, then each area is deleted on its
  // own (deleteAreaAction re-checks it has no projects). Failures are
  // reported per area and stay ticked; successes drop off the list.
  const handleBulkDeleteAreas = async () => {
    const ids = [...areaDeleteIds];
    if (ids.length === 0) return;
    if (
      !window.confirm(
        `Delete ${ids.length} area${ids.length === 1 ? "" : "s"}? This cannot be undone.\n\nAreas that still have projects will be skipped.`,
      )
    )
      return;
    setBulkDeletingAreas(true);
    setMessage(null);
    const failed: string[] = [];
    const failedIds: string[] = [];
    const deletedNames: string[] = [];
    for (const id of ids) {
      const name = areas.find((a) => a.id === id)?.name || "Unknown";
      const res = await deleteAreaAction(id);
      if (res.success) deletedNames.push(name);
      else {
        failed.push(`${name}: ${res.error}`);
        failedIds.push(id);
      }
    }
    setAreaDeleteIds(new Set(failedIds));
    setSelectedAreaNames((prev) =>
      prev.filter((n) => !deletedNames.includes(n)),
    );
    setBulkDeletingAreas(false);
    setMessage(
      failed.length === 0
        ? {
            type: "success",
            text: `Deleted ${deletedNames.length} area${deletedNames.length === 1 ? "" : "s"}.`,
          }
        : {
            type: "error",
            text: `Deleted ${deletedNames.length}. Could not delete ${failed.length} — ${failed.join(" | ")}`,
          },
    );
    fetchData();
  };

  // Same pattern as handleBulkDeleteAreas: one confirm, then each project
  // through deleteProjectAction (which refuses one with registrations).
  // Failures are listed and stay ticked.
  const handleBulkDeleteProjects = async () => {
    const ids = [...projectDeleteIds];
    if (ids.length === 0) return;
    // Named, because some may have been ticked on another page.
    const names = ids
      .map((id) => projects.find((p) => p.id === id)?.name || "Unknown")
      .join("\n");
    if (
      !window.confirm(
        `Delete ${ids.length} project${ids.length === 1 ? "" : "s"}? This cannot be undone.\n\n${names}\n\nProjects that already have registrations will be skipped.`,
      )
    )
      return;
    setBulkDeletingProjects(true);
    setMessage(null);
    const failed: string[] = [];
    const failedIds: string[] = [];
    let deleted = 0;
    for (const id of ids) {
      const name = projects.find((p) => p.id === id)?.name || "Unknown";
      const res = await deleteProjectAction(id);
      if (res.success) deleted++;
      else {
        failed.push(`${name}: ${res.error}`);
        failedIds.push(id);
      }
    }
    setProjectDeleteIds(new Set(failedIds));
    setBulkDeletingProjects(false);
    setMessage(
      failed.length === 0
        ? {
            type: "success",
            text: `Deleted ${deleted} project${deleted === 1 ? "" : "s"}.`,
          }
        : {
            type: "error",
            text: `Deleted ${deleted}. Could not delete ${failed.length} — ${failed.join(" | ")}`,
          },
    );
    fetchData();
  };

  const handleDeleteProject = async (id: string, name: string) => {
    if (!window.confirm(`Delete project "${name}"? This cannot be undone.`))
      return;
    const res = await deleteProjectAction(id);
    if (res.success) {
      fetchData();
    } else {
      alert(res.error);
    }
  };

  const handleSubmitProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName.trim() || !projectAreaId) {
      setMessage({
        type: "error",
        text: "Please provide a project name and select an area.",
      });
      return;
    }

    setLoading(true);
    setMessage(null);

    const payload = {
      name: projectName.trim(),
      areaId: projectAreaId,
      location: projectLocation.trim() || undefined,
      googleMapsUrl: projectGoogleMapsUrl.trim() || undefined,
      basePrice: basePrice ? parseFloat(basePrice) : undefined,
      mrpDefault: mrpDefault ? parseFloat(mrpDefault) : undefined,
    };

    const res = editingProjectId
      ? await updateProjectAction(editingProjectId, payload)
      : await createProjectAction({
          ...payload,
          directorIds: selectedDirectorIds,
        });

    if (res.success) {
      setMessage({ type: "success", text: res.message! });
      resetProjectForm();
      setIsProjectModalOpen(false);
      fetchData();
    } else {
      setMessage({ type: "error", text: res.error! });
    }
    setLoading(false);
  };

  const openEditProject = (project: any) => {
    setEditingProjectId(project.id);
    setProjectName(project.name);
    setProjectAreaId(project.s_areas?.id || "");
    setProjectLocation(project.location || "");
    setProjectGoogleMapsUrl(project.google_maps_url || "");
    setBasePrice(project.base_price != null ? String(project.base_price) : "");
    setMrpDefault(
      project.mrp_default != null ? String(project.mrp_default) : "",
    );
    setMessage(null);
    setIsProjectModalOpen(true);
  };

  const openDirectorsModal = (project: any) => {
    setDirectorsProject(project);
    setDirectorsDraft(
      (project.s_director_projects || []).map((dp: any) => dp.director_id),
    );
    setDirectorSearch("");
    setMessage(null);
  };

  const toggleDirectorDraft = (id: string) => {
    setDirectorsDraft((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id],
    );
  };

  const handleSaveDirectors = async () => {
    if (!directorsProject) return;
    setSavingDirectors(true);
    const res = await setProjectDirectorsAction(
      directorsProject.id,
      directorsDraft,
    );
    if (res.success) {
      setMessage({ type: "success", text: res.message! });
      setDirectorsProject(null);
      fetchData();
    } else {
      setMessage({ type: "error", text: res.error! });
    }
    setSavingDirectors(false);
  };

  const toggleDirectorSelection = (id: string) => {
    setSelectedDirectorIds((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id],
    );
  };

  const formatPrice = (value: number | null) =>
    value == null
      ? "—"
      : new Intl.NumberFormat("en-IN", {
          style: "currency",
          currency: "INR",
          maximumFractionDigits: 0,
        }).format(value);

  const filteredAreas = areaSearchQuery.trim()
    ? areas.filter((a) =>
        a.name.toLowerCase().includes(areaSearchQuery.trim().toLowerCase()),
      )
    : areas;

  const filteredProjects = projects
    .filter(
      (p) =>
        selectedAreaNames.length === 0 ||
        selectedAreaNames.includes(p.s_areas?.name),
    )
    .filter((p) => {
      if (!projectSearchQuery.trim()) return true;
      const q = projectSearchQuery.trim().toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        (p.location || "").toLowerCase().includes(q) ||
        (p.s_areas?.name || "").toLowerCase().includes(q)
      );
    });

  const totalProjectPages = Math.max(
    1,
    Math.ceil(filteredProjects.length / PROJECTS_PER_PAGE),
  );
  // Deleting the last project on the last page leaves that page gone.
  const currentProjectPage = Math.min(projectPage, totalProjectPages);
  const firstProjectIndex = (currentProjectPage - 1) * PROJECTS_PER_PAGE;
  const pagedProjects = filteredProjects.slice(
    firstProjectIndex,
    firstProjectIndex + PROJECTS_PER_PAGE,
  );

  return (
    <div className="space-y-6">
      {message && !isAreaModalOpen && !isProjectModalOpen && (
        <MessageBanner message={message} />
      )}

      <div>
        <div className="bg-white border border-[#e8ecf2] rounded-xl shadow-sm overflow-hidden flex flex-col min-h-[500px]">
          <div className="p-5 border-b border-[#e8ecf2] bg-[#f7f8fa] flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
            <h2 className="text-lg font-bold text-[#0f1d33] flex items-center gap-2 shrink-0">
              <Building2 className="w-5 h-5 text-[#1e3a5f]" />
              Projects
              <span className="text-xs font-semibold text-[#5a6a82] bg-white border border-[#e8ecf2] px-2 py-0.5 rounded-full">
                {filteredProjects.length}
              </span>
            </h2>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="w-full sm:w-56">
                <MultiSelectFilter
                  icon={MapPin}
                  label="Areas"
                  options={areas.map((a) => a.name)}
                  selected={selectedAreaNames}
                  onChange={(names) => {
                    setSelectedAreaNames(names);
                    setProjectPage(1);
                  }}
                />
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5a6a82]" />
                <input
                  type="text"
                  placeholder="Search projects, location..."
                  value={projectSearchQuery}
                  onChange={(e) => {
                    setProjectSearchQuery(e.target.value);
                    setProjectPage(1);
                  }}
                  className="w-full bg-white border border-[#e8ecf2] rounded-lg pl-9 pr-3 py-2 text-sm text-[#0f1d33] focus:outline-none focus:ring-1 focus:ring-[#1e3a5f]"
                />
              </div>
              {canManage && (
                <button
                  onClick={() => {
                    resetProjectForm();
                    setMessage(null);
                    setIsProjectModalOpen(true);
                  }}
                  className="shrink-0 flex items-center gap-1.5 gradient-gold text-white px-3 py-2 rounded-lg font-semibold shadow-lg shadow-[#c4a55a]/20 transition-all text-xs"
                  title="Create Project"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create
                </button>
              )}
              {canManage && (
                <button
                  onClick={() => {
                    setMessage(null);
                    setIsManageAreasOpen(true);
                  }}
                  className="shrink-0 flex items-center gap-1.5 bg-white border border-[#e8ecf2] text-[#0f1d33] px-3 py-2 rounded-lg font-semibold shadow-sm hover:bg-[#f3f5f8] transition-colors text-xs"
                  title="Create, rename or delete areas"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#c4a55a]" />
                  Manage Areas
                </button>
              )}
            </div>
          </div>
          {canManage && projectDeleteIds.size > 0 && (
            <div className="flex items-center justify-between gap-3 bg-red-50 border-b border-red-100 px-5 py-2.5">
              <span className="text-sm font-semibold text-red-700">
                {projectDeleteIds.size} project
                {projectDeleteIds.size === 1 ? "" : "s"} selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setProjectDeleteIds(new Set())}
                  disabled={bulkDeletingProjects}
                  className="px-2.5 py-1.5 text-xs font-semibold text-[#5a6a82] hover:bg-white rounded-lg transition-colors"
                >
                  Clear
                </button>
                <button
                  onClick={handleBulkDeleteProjects}
                  disabled={bulkDeletingProjects}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors disabled:opacity-50"
                >
                  {bulkDeletingProjects ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  Delete {projectDeleteIds.size} Selected
                </button>
              </div>
            </div>
          )}
          <div className="p-0 overflow-y-auto flex-1">
            {loadingData ? (
              <div className="flex justify-center p-8">
                <Loader2 className="w-6 h-6 animate-spin text-[#5a6a82]" />
              </div>
            ) : filteredProjects.length === 0 ? (
              <div className="p-8 text-center text-[#5a6a82]">
                {selectedAreaNames.length > 0 || projectSearchQuery
                  ? "No projects match the selected areas / search."
                  : "No projects yet."}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#f3f5f8] text-[#5a6a82] text-xs uppercase tracking-wider font-semibold border-y border-[#e8ecf2] whitespace-nowrap">
                      {canManage && (
                        <th className="p-3 w-10">
                          <input
                            type="checkbox"
                            checked={
                              pagedProjects.length > 0 &&
                              pagedProjects.every((p) =>
                                projectDeleteIds.has(p.id),
                              )
                            }
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setProjectDeleteIds((prev) => {
                                const next = new Set(prev);
                                pagedProjects.forEach((p) =>
                                  checked ? next.add(p.id) : next.delete(p.id),
                                );
                                return next;
                              });
                            }}
                            disabled={bulkDeletingProjects}
                            className="w-4 h-4 accent-[#c4a55a] cursor-pointer"
                            title="Select all on this page"
                          />
                        </th>
                      )}
                      <th className="p-3 w-14 text-center">Sr. No.</th>
                      <th className="p-3">Area / Project</th>
                      <th className="p-3">Base Price</th>
                      <th className="p-3">MRP (Default)</th>
                      {showDirectors && <th className="p-3">Director(s)</th>}
                      {canManage && <th className="p-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e8ecf2]">
                    {pagedProjects.map((project, index) => (
                      <tr
                        key={project.id}
                        className={`transition-colors ${projectDeleteIds.has(project.id) ? "bg-red-50/60" : "hover:bg-[#f7f8fa]"}`}
                      >
                        {canManage && (
                          <td className="p-3 align-top">
                            <input
                              type="checkbox"
                              checked={projectDeleteIds.has(project.id)}
                              onChange={() =>
                                setProjectDeleteIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(project.id))
                                    next.delete(project.id);
                                  else next.add(project.id);
                                  return next;
                                })
                              }
                              disabled={bulkDeletingProjects}
                              className="w-4 h-4 accent-[#c4a55a] cursor-pointer"
                            />
                          </td>
                        )}
                        <td className="p-3 align-top text-center text-sm text-[#5a6a82]">
                          {firstProjectIndex + index + 1}
                        </td>
                        <td className="p-3 align-top">
                          <div className="flex flex-col items-start gap-1">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-[#1e3a5f]">
                              {project.s_areas?.name || "N/A"}
                            </span>
                            <span className="font-bold text-sm text-[#0f1d33] leading-snug">
                              {project.name}
                            </span>
                            {project.location && (
                              <span className="text-xs text-[#5a6a82] leading-snug">
                                {project.location}
                              </span>
                            )}
                            {project.google_maps_url && (
                              <a
                                href={project.google_maps_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-1 text-xs font-semibold text-[#c4a55a] hover:underline"
                                title="Open in Google Maps"
                              >
                                <MapPin className="w-3.5 h-3.5" />
                                View on Map
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="p-3 align-top text-sm text-[#0f1d33] font-medium whitespace-nowrap">
                          {formatPrice(project.base_price)}
                        </td>
                        <td className="p-3 align-top text-sm text-[#0f1d33] font-medium whitespace-nowrap">
                          {formatPrice(project.mrp_default)}
                        </td>
                        {showDirectors && <td className="p-3 align-top">
                          <button
                            onClick={() => openDirectorsModal(project)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-[#e8ecf2] bg-white text-[#1e3a5f] hover:bg-[#f3f5f8] transition-colors whitespace-nowrap"
                          >
                            <Users className="w-3.5 h-3.5" />
                            Directors
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                (project.s_director_projects || []).length === 0
                                  ? "bg-amber-50 text-amber-700"
                                  : "bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {(project.s_director_projects || []).length}
                            </span>
                          </button>
                        </td>}
                        {canManage && (
                          <td className="p-3 align-top text-right whitespace-nowrap">
                            <button
                              onClick={() => openEditProject(project)}
                              className="text-[#1e3a5f] font-semibold text-xs hover:underline mr-3"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() =>
                                handleDeleteProject(project.id, project.name)
                              }
                              className="text-red-500 font-semibold text-xs hover:underline"
                            >
                              Delete
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {!loadingData && filteredProjects.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e8ecf2] px-5 py-3 text-sm text-[#5a6a82]">
              <p>
                Showing {firstProjectIndex + 1}–
                {firstProjectIndex + pagedProjects.length} of{" "}
                {filteredProjects.length}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous page"
                  onClick={() => setProjectPage(currentProjectPage - 1)}
                  disabled={currentProjectPage === 1}
                  className="p-2 rounded-lg border border-[#e8ecf2] bg-white text-black hover:bg-[#f3f5f8] disabled:opacity-40 disabled:hover:bg-white transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-semibold text-[#0f1d33] px-1">
                  Page {currentProjectPage} of {totalProjectPages}
                </span>
                <button
                  type="button"
                  aria-label="Next page"
                  onClick={() => setProjectPage(currentProjectPage + 1)}
                  disabled={currentProjectPage === totalProjectPages}
                  className="p-2 rounded-lg border border-[#e8ecf2] bg-white text-black hover:bg-[#f3f5f8] disabled:opacity-40 disabled:hover:bg-white transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {isManageAreasOpen && !isAreaModalOpen && (
        <Modal
          title="Manage Areas"
          icon={MapPin}
          onClose={() => setIsManageAreasOpen(false)}
        >
          <div className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#a0abbb]" />
                <input
                  type="text"
                  placeholder="Search areas..."
                  value={areaSearchQuery}
                  onChange={(e) => setAreaSearchQuery(e.target.value)}
                  className="w-full h-10 bg-[#f7f8fa] border border-[#e8ecf2] rounded-lg pl-9 pr-3 text-sm text-[#0f1d33] placeholder:text-[#a0abbb] focus:outline-none focus:bg-white focus:border-[#c4a55a] focus:ring-1 focus:ring-[#c4a55a]"
                />
              </div>
              <button
                onClick={() => {
                  setMessage(null);
                  setAreaName("");
                  setEditingAreaId(null);
                  setIsAreaModalOpen(true);
                }}
                className="shrink-0 h-10 inline-flex items-center gap-1.5 gradient-gold text-white px-3.5 rounded-lg font-semibold shadow-sm hover:opacity-90 transition-opacity text-sm"
              >
                <Plus className="w-4 h-4" />
                New Area
              </button>
            </div>

            {message && <MessageBanner message={message} />}

            {areaDeleteIds.size > 0 && (
              <div className="flex items-center justify-between gap-3 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
                <span className="text-sm font-semibold text-red-700">
                  {areaDeleteIds.size} selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setAreaDeleteIds(new Set())}
                    disabled={bulkDeletingAreas}
                    className="px-2.5 py-1.5 text-xs font-semibold text-[#5a6a82] hover:bg-white rounded-lg transition-colors"
                  >
                    Clear
                  </button>
                  <button
                    onClick={handleBulkDeleteAreas}
                    disabled={bulkDeletingAreas}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors disabled:opacity-50"
                  >
                    {bulkDeletingAreas ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    Delete {areaDeleteIds.size} Selected
                  </button>
                </div>
              </div>
            )}

            <div className="border border-[#e8ecf2] rounded-xl overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-2 bg-[#f7f8fa] border-b border-[#e8ecf2] text-[11px] font-semibold uppercase tracking-wide text-[#5a6a82]">
                <input
                  type="checkbox"
                  checked={
                    filteredAreas.length > 0 &&
                    filteredAreas.every((a) => areaDeleteIds.has(a.id))
                  }
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAreaDeleteIds((prev) => {
                      const next = new Set(prev);
                      filteredAreas.forEach((a) =>
                        checked ? next.add(a.id) : next.delete(a.id),
                      );
                      return next;
                    });
                  }}
                  disabled={filteredAreas.length === 0 || bulkDeletingAreas}
                  className="w-4 h-4 accent-[#c4a55a] cursor-pointer"
                  title="Select all shown"
                />
                <span className="flex-1">Area</span>
                <span>
                  {filteredAreas.length} area
                  {filteredAreas.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="divide-y divide-[#e8ecf2] max-h-[50vh] overflow-y-auto">
                {filteredAreas.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#5a6a82]">
                    {areaSearchQuery
                      ? "No areas match your search."
                      : "No areas created yet."}
                  </p>
                ) : (
                  filteredAreas.map((area) => {
                    const count = projects.filter(
                      (p) => p.s_areas?.id === area.id,
                    ).length;
                    return (
                      <div
                        key={area.id}
                        className={`group flex items-center gap-3 px-4 py-3 transition-colors ${areaDeleteIds.has(area.id) ? "bg-red-50/60" : "hover:bg-[#f7f8fa]"}`}
                      >
                        <input
                          type="checkbox"
                          checked={areaDeleteIds.has(area.id)}
                          onChange={() =>
                            setAreaDeleteIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(area.id)) next.delete(area.id);
                              else next.add(area.id);
                              return next;
                            })
                          }
                          disabled={bulkDeletingAreas}
                          className="w-4 h-4 accent-[#c4a55a] cursor-pointer shrink-0"
                        />
                        <div className="w-8 h-8 rounded-lg bg-[#c4a55a]/10 flex items-center justify-center shrink-0">
                          <MapPin className="w-4 h-4 text-[#c4a55a]" />
                        </div>
                        <span
                          className="flex-1 min-w-0 truncate text-sm font-semibold text-[#0f1d33]"
                          title={area.name}
                        >
                          {area.name}
                        </span>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            count > 0
                              ? "bg-[#1e3a5f]/10 text-[#1e3a5f]"
                              : "bg-[#f3f5f8] text-[#a0abbb]"
                          }`}
                        >
                          {count} project{count === 1 ? "" : "s"}
                        </span>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            onClick={() => openEditArea(area)}
                            className="p-2 text-[#5a6a82] hover:text-[#1e3a5f] hover:bg-[#1e3a5f]/10 rounded-lg transition-colors"
                            title="Rename Area"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteArea(area.id, area.name)}
                            className="p-2 text-[#a0abbb] hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Delete Area"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </Modal>
      )}

      {isAreaModalOpen && (
        <Modal
          title={editingAreaId ? "Edit Area" : "Create New Area"}
          icon={MapPin}
          onClose={() => setIsAreaModalOpen(false)}
        >
          <form onSubmit={handleSubmitArea} className="p-6">
            {message?.type === "error" && <ErrorBanner text={message.text} />}
            <div className="mb-6">
              <label className="block text-sm font-semibold text-[#0f1d33] mb-2">
                Area Name
              </label>
              <input
                type="text"
                required
                value={areaName}
                onChange={(e) => setAreaName(e.target.value)}
                placeholder="e.g. North Zone, Sector 45..."
                className="w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg px-4 py-2.5 text-[#0f1d33] text-sm focus:outline-none focus:border-[#c4a55a] focus:ring-1 focus:ring-[#c4a55a]"
              />
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setIsAreaModalOpen(false)}
                className="px-4 py-2 text-[#5a6a82] font-semibold hover:bg-[#f3f5f8] rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="gradient-gold text-white font-semibold rounded-lg shadow-lg shadow-[#c4a55a]/20 px-6 py-2 flex items-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : editingAreaId ? (
                  "Save Changes"
                ) : (
                  "Create Area"
                )}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {directorsProject && (
        <Modal
          title={`Directors — ${directorsProject.name}`}
          icon={Users}
          onClose={() => setDirectorsProject(null)}
        >
          <div className="flex flex-col max-h-[70vh]">
            <div className="p-4 border-b border-[#e8ecf2] shrink-0">
              <p className="text-sm text-[#0f1d33] mb-3">
                <span className="font-bold">{directorsDraft.length}</span>{" "}
                {directorsDraft.length === 1 ? "Director" : "Directors"}{" "}
                assigned
                {canManage && directors.length > 0 && (
                  <span className="text-[#5a6a82] font-normal">
                    {" "}
                    of {directors.length} available
                  </span>
                )}
              </p>
              {canManage && directors.length > 0 && (
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5a6a82]" />
                  <input
                    type="text"
                    autoFocus
                    value={directorSearch}
                    onChange={(e) => setDirectorSearch(e.target.value)}
                    placeholder="Search Directors..."
                    className="w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg pl-9 pr-3 py-2 text-sm text-[#0f1d33] focus:outline-none focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]"
                  />
                </div>
              )}
            </div>

            <div className="overflow-y-auto flex-1">
              {(() => {
                // View-only roles see just who's assigned, from the project
                // itself; managers see every Director so they can add as
                // well as remove.
                const source: { id: string; full_name: string }[] = canManage
                  ? directors
                  : (directorsProject.s_director_projects || []).map(
                      (dp: any) => ({
                        id: dp.director_id,
                        full_name: dp.s_realestate_users?.full_name || "Unnamed",
                      }),
                    );
                const q = directorSearch.trim().toLowerCase();
                const visible = q
                  ? source.filter((d) =>
                      (d.full_name || "").toLowerCase().includes(q),
                    )
                  : source;

                if (canManage && directors.length === 0)
                  return (
                    <p className="px-4 py-8 text-center text-sm text-[#5a6a82]">
                      No Director accounts exist yet.
                    </p>
                  );
                if (visible.length === 0)
                  return (
                    <p className="px-4 py-8 text-center text-sm text-[#5a6a82]">
                      {q
                        ? "No Director matches that search."
                        : "No Directors assigned to this project yet."}
                    </p>
                  );

                return (
                  <ul className="divide-y divide-[#e8ecf2]">
                    {visible.map((director) => {
                      const assigned = directorsDraft.includes(director.id);
                      return (
                        <li key={director.id}>
                          <button
                            type="button"
                            role={canManage ? "switch" : undefined}
                            aria-checked={canManage ? assigned : undefined}
                            disabled={!canManage || savingDirectors}
                            onClick={() => toggleDirectorDraft(director.id)}
                            className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${canManage ? "hover:bg-[#f3f5f8] cursor-pointer" : "cursor-default"}`}
                          >
                            <span className="text-sm font-medium text-[#0f1d33] truncate">
                              {director.full_name}
                            </span>
                            {/* The whole row is the switch. View-only roles
                                can't change it, so they get a plain label. */}
                            {canManage ? (
                              <span
                                aria-hidden="true"
                                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${assigned ? "bg-emerald-500" : "bg-[#a0abbb]"}`}
                              >
                                <span
                                  className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${assigned ? "translate-x-6" : "translate-x-1"}`}
                                />
                              </span>
                            ) : (
                              <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                                <CheckCircle2 className="w-3 h-3" />
                                Assigned
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                );
              })()}
            </div>

            {canManage && (
              <div className="p-4 border-t border-[#e8ecf2] bg-[#f7f8fa] flex justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setDirectorsProject(null)}
                  className="px-4 py-2 text-[#5a6a82] font-semibold hover:bg-[#e8ecf2] rounded-lg transition-colors text-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveDirectors}
                  disabled={savingDirectors}
                  className="bg-[#1e3a5f] text-white font-semibold rounded-lg px-6 py-2 flex items-center gap-2 hover:bg-[#0f1d33] transition-colors disabled:opacity-50 text-sm"
                >
                  {savingDirectors ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    "Save Changes"
                  )}
                </button>
              </div>
            )}
          </div>
        </Modal>
      )}

      {isProjectModalOpen && (
        <Modal
          title={editingProjectId ? "Edit Project" : "Create New Project"}
          icon={Building2}
          onClose={() => setIsProjectModalOpen(false)}
          wide
        >
          <form onSubmit={handleSubmitProject} className="p-6">
            {message?.type === "error" && <ErrorBanner text={message.text} />}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-sm font-semibold text-[#0f1d33] mb-2">
                  Project Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="e.g. Prestige Falcon City"
                  className="w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg px-4 py-2 text-[#0f1d33] text-sm focus:outline-none focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#0f1d33] mb-2">
                  Area <span className="text-red-500">*</span>
                </label>
                {areas.length === 0 ? (
                  <div className="bg-amber-50 border border-amber-200 p-2.5 rounded-lg text-amber-800 text-xs">
                    You need to create an Area first.
                  </div>
                ) : (
                  <div className="relative">
                    <select
                      required
                      value={projectAreaId}
                      onChange={(e) => setProjectAreaId(e.target.value)}
                      // appearance-none + our own chevron: the native arrow
                      // sat flush against the right border.
                      className="w-full appearance-none bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg pl-4 pr-10 py-2 text-[#0f1d33] text-sm focus:outline-none focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f] cursor-pointer"
                    >
                      <option value="" disabled>
                        Select an Area
                      </option>
                      {areas.map((area) => (
                        <option key={area.id} value={area.id}>
                          {area.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5a6a82]" />
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-sm font-semibold text-[#0f1d33] mb-2">
                  Location (Optional)
                </label>
                <input
                  type="text"
                  value={projectLocation}
                  onChange={(e) => setProjectLocation(e.target.value)}
                  placeholder="e.g. Sadashivpet"
                  className="w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg px-4 py-2 text-[#0f1d33] text-sm focus:outline-none focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#0f1d33] mb-2">
                  Google Maps URL (Optional)
                </label>
                <input
                  type="url"
                  value={projectGoogleMapsUrl}
                  onChange={(e) => setProjectGoogleMapsUrl(e.target.value)}
                  placeholder="https://maps.google.com/..."
                  className="w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg px-4 py-2 text-[#0f1d33] text-sm focus:outline-none focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-sm font-semibold text-[#0f1d33] mb-1">
                  Base Price (₹/sq.yard)
                </label>
                <p className="text-xs text-[#5a6a82] mb-2">
                  Commission calc only — never shown to customers.
                </p>
                <div className="relative">
                  <IndianRupee className="absolute left-3 top-2.5 w-4 h-4 text-[#5a6a82]" />
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={basePrice}
                    onChange={(e) => setBasePrice(e.target.value)}
                    placeholder="e.g. 8000"
                    className="w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg pl-9 pr-4 py-2 text-[#0f1d33] text-sm focus:outline-none focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#0f1d33] mb-1">
                  Default MRP (₹/sq.yard)
                </label>
                <p className="text-xs text-[#5a6a82] mb-2">
                  Pre-fills on New Registration — sellers can adjust.
                </p>
                <div className="relative">
                  <IndianRupee className="absolute left-3 top-2.5 w-4 h-4 text-[#5a6a82]" />
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={mrpDefault}
                    onChange={(e) => setMrpDefault(e.target.value)}
                    placeholder="e.g. 20000"
                    className="w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg pl-9 pr-4 py-2 text-[#0f1d33] text-sm focus:outline-none focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]"
                  />
                </div>
              </div>
            </div>

            {/* Create only: an existing project's Directors are changed from
                its own Directors popup. */}
            {!editingProjectId && (
              <div className="mb-6">
                <label className="block text-sm font-semibold text-[#0f1d33] mb-2 flex justify-between">
                  <span>Assign Director(s)</span>
                  <span className="text-[#5a6a82] font-normal text-xs">
                    {selectedDirectorIds.length} selected
                  </span>
                </label>
                {directors.length === 0 ? (
                  <div className="bg-[#f3f5f8] border border-[#e8ecf2] p-4 rounded-lg text-[#5a6a82] text-sm">
                    No Director accounts exist yet — assign later once one is
                    created.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {directors.map((director) => {
                      const selected = selectedDirectorIds.includes(director.id);
                      return (
                        <button
                          key={director.id}
                          type="button"
                          onClick={() => toggleDirectorSelection(director.id)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all border ${
                            selected
                              ? "bg-[#0f1d33] text-white border-[#0f1d33]"
                              : "bg-white text-[#5a6a82] border-[#e8ecf2] hover:border-[#c4a55a]"
                          }`}
                        >
                          {director.full_name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setIsProjectModalOpen(false)}
                className="px-4 py-2 text-[#5a6a82] font-semibold hover:bg-[#f3f5f8] rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || areas.length === 0}
                className="bg-[#1e3a5f] text-white font-semibold rounded-lg px-6 py-2 flex items-center gap-2 hover:bg-[#0f1d33] transition-colors disabled:opacity-50"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : editingProjectId ? (
                  "Save Changes"
                ) : (
                  "Create Project"
                )}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

/** Documents tab: pick an Area, then a Project in it (both searchable),
 * and see that project's documents straight from the website's Sanity
 * content — see sanity-documents-actions.ts. */
function SanityDocumentsTab() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [areas, setAreas] = useState<{ id: string; name: string }[]>([]);
  const [projects, setProjects] = useState<SanityDocProject[]>([]);
  const [areaId, setAreaId] = useState("");
  const [projectId, setProjectId] = useState("");

  useEffect(() => {
    getSanityDocumentsAction().then((res) => {
      if (res.success) {
        setAreas(res.areas);
        setProjects(res.projects);
      } else {
        setError(res.error);
      }
      setLoading(false);
    });
  }, []);

  const areaProjects = projects.filter((p) => p.areaId === areaId);
  const project = projects.find((p) => p.id === projectId) || null;
  const totalFiles = project
    ? project.groups.reduce((n, g) => n + g.files.length, 0)
    : 0;
  const formatSize = (bytes: number | null) =>
    bytes == null
      ? ""
      : bytes >= 1048576
        ? `${(bytes / 1048576).toFixed(1)} MB`
        : `${Math.max(1, Math.round(bytes / 1024))} KB`;

  if (loading) {
    return (
      <div className="bg-white border border-[#e8ecf2] rounded-xl shadow-sm flex items-center justify-center h-[400px]">
        <Loader2 className="w-6 h-6 animate-spin text-[#c4a55a]" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#e8ecf2] rounded-xl shadow-sm p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="flex items-center gap-1.5 text-sm font-medium text-[#0f1d33] mb-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#5a6a82]" /> Area
          </label>
          <SearchableSelect
            value={areaId}
            onChange={(id) => {
              setAreaId(id);
              setProjectId("");
            }}
            options={areas}
            placeholder="Select an area"
            title="Select an area"
            searchPlaceholder="Search areas..."
            noResultsText="No areas match."
          />
        </div>
        <div>
          <label className="flex items-center gap-1.5 text-sm font-medium text-[#0f1d33] mb-1.5">
            <Building2 className="w-3.5 h-3.5 text-[#5a6a82]" /> Project
          </label>
          <SearchableSelect
            value={projectId}
            onChange={setProjectId}
            options={areaProjects.map((p) => ({ id: p.id, name: p.name }))}
            placeholder={
              !areaId
                ? "Select an area first"
                : areaProjects.length === 0
                  ? "No projects in this area"
                  : "Select a project"
            }
            title="Select a project"
            searchPlaceholder="Search projects..."
            noResultsText="No projects match."
            disabled={!areaId || areaProjects.length === 0}
          />
        </div>
      </div>

      {error ? (
        <div className="bg-red-50 border border-red-100 text-red-700 rounded-xl p-4 flex items-start gap-2 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          {error}
        </div>
      ) : !project ? (
        <div className="bg-white border border-[#e8ecf2] rounded-xl shadow-sm flex flex-col items-center justify-center h-[320px] text-center px-6">
          <FileText className="w-10 h-10 text-[#e8ecf2] mb-3" />
          <h3 className="text-lg font-bold text-[#0f1d33]">
            Select an area and a project
          </h3>
          <p className="text-[#5a6a82] text-sm mt-1">
            Their brochures, layouts and certificates will show here.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#e8ecf2] rounded-xl shadow-sm">
          <div className="p-4 border-b border-[#e8ecf2] flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-lg font-bold text-[#0f1d33]">
                {project.name}
              </h3>
              {project.location && (
                <p className="text-sm text-[#5a6a82] mt-0.5">
                  {project.location}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {!project.showOnWebsite && (
                <span className="px-2 py-0.5 rounded text-xs font-semibold bg-amber-50 text-amber-700">
                  Hidden on website
                </span>
              )}
              <span className="px-2 py-0.5 rounded text-xs font-semibold bg-[#1e3a5f]/10 text-[#1e3a5f]">
                {totalFiles} document{totalFiles === 1 ? "" : "s"}
              </span>
            </div>
          </div>
          {totalFiles === 0 ? (
            <p className="p-8 text-center text-sm text-[#5a6a82]">
              No documents uploaded for this project in Sanity yet.
            </p>
          ) : (
            <div className="divide-y divide-[#e8ecf2]">
              {project.groups
                .filter((g) => g.files.length > 0)
                .map((g) => (
                  <div key={g.key} className="p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#5a6a82] mb-2">
                      {g.label}
                    </p>
                    <div className="space-y-2">
                      {g.files.map((f, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between gap-3 border border-[#e8ecf2] rounded-lg px-3 py-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText className="w-4 h-4 text-[#c4a55a] shrink-0" />
                            <span
                              className="text-sm text-[#0f1d33] truncate"
                              title={f.filename}
                            >
                              {f.filename}
                            </span>
                            {f.size != null && (
                              <span className="text-xs text-[#a0abbb] shrink-0">
                                {formatSize(f.size)}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <a
                              href={f.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 text-xs font-semibold text-[#1e3a5f] hover:bg-[#f3f5f8] rounded-lg transition-colors"
                            >
                              View
                            </a>
                            <a
                              href={`${f.url}?dl=${encodeURIComponent(f.filename)}`}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0f1d33] hover:bg-[#1e3a5f] rounded-lg transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" /> Download
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ComingSoon() {
  return (
    <div className="bg-white border border-[#e8ecf2] rounded-xl shadow-sm flex flex-col items-center justify-center h-[600px] text-center px-6">
      <FileText className="w-10 h-10 text-[#e8ecf2] mb-3" />
      <h3 className="text-lg font-bold text-[#0f1d33]">Coming Soon</h3>
      <p className="text-[#5a6a82] text-sm mt-1">
        Document management is on its way.
      </p>
    </div>
  );
}

function DocumentsTab({ canManage }: { canManage: boolean }) {
  const [documents, setDocuments] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [documentType, setDocumentType] = useState("brochure");
  const [file, setFile] = useState<File | null>(null);

  const [filterProjectId, setFilterProjectId] = useState("all");
  const [filterDocType, setFilterDocType] = useState("all");

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  const fetchData = async () => {
    setLoadingData(true);
    const [docsRes, projRes] = await Promise.all([
      getDocumentsAction(),
      getProjectsAction(),
    ]);
    if (docsRes.success) setDocuments(docsRes.data);
    if (projRes.success) setProjects(projRes.data);
    setLoadingData(false);
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProjectId || !file) {
      setMessage({
        type: "error",
        text: "Please select a project and a file.",
      });
      return;
    }

    setLoading(true);
    setMessage(null);

    const formData = new FormData();
    formData.append("file", file);
    formData.append("projectId", selectedProjectId);
    formData.append("documentType", documentType);

    const res = await uploadDocumentAction(formData);

    if (res.success) {
      setMessage({ type: "success", text: res.message! });
      setFile(null);
      setSelectedProjectId("");
      setDocumentType("brochure");
      setIsModalOpen(false);
      fetchData();
    } else {
      setMessage({ type: "error", text: res.error! });
    }
    setLoading(false);
  };

  const handleDelete = async (id: string, fileUrl: string, docType: string) => {
    if (
      !window.confirm(
        "Are you sure you want to delete this document? This cannot be undone.",
      )
    )
      return;
    setLoadingData(true);
    const res = await deleteDocumentAction(id, fileUrl, docType);
    if (res.success) {
      fetchData();
    } else {
      alert(res.error);
      setLoadingData(false);
    }
  };

  const filteredDocs = documents.filter((doc) => {
    const matchProject =
      filterProjectId === "all" || doc.project_id === filterProjectId;
    const matchType =
      filterDocType === "all" || doc.document_type === filterDocType;
    return matchProject && matchType;
  });

  return (
    <div className="space-y-6">
      {canManage && (
        <div className="flex justify-end">
          <button
            onClick={() => {
              setMessage(null);
              setFile(null);
              setSelectedProjectId("");
              setIsModalOpen(true);
            }}
            className="flex items-center gap-2 gradient-gold text-white px-4 py-2 rounded-lg font-semibold shadow-lg shadow-[#c4a55a]/20 transition-all w-fit"
          >
            <Plus className="w-4 h-4" />
            Upload Document
          </button>
        </div>
      )}

      {message && !isModalOpen && <MessageBanner message={message} />}

      <div className="bg-white border border-[#e8ecf2] rounded-xl shadow-sm overflow-hidden flex flex-col">
        <div className="p-4 border-b border-[#e8ecf2] bg-[#f7f8fa] flex flex-col sm:flex-row gap-4 items-center justify-between">
          <div className="flex items-center gap-2 text-[#5a6a82] font-semibold">
            <Filter className="w-4 h-4" /> Filters
          </div>
          <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
            <select
              value={filterProjectId}
              onChange={(e) => setFilterProjectId(e.target.value)}
              className="bg-white border border-[#e8ecf2] rounded-lg px-3 py-1.5 text-sm text-[#0f1d33] focus:outline-none focus:ring-1 focus:ring-[#1e3a5f]"
            >
              <option value="all">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={filterDocType}
              onChange={(e) => setFilterDocType(e.target.value)}
              className="bg-white border border-[#e8ecf2] rounded-lg px-3 py-1.5 text-sm text-[#0f1d33] focus:outline-none focus:ring-1 focus:ring-[#1e3a5f] capitalize"
            >
              <option value="all">All Types</option>
              <option value="brochure">Brochures</option>
              <option value="layout">Layouts</option>
              <option value="linkdocument">Link Documents</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto min-h-[400px]">
          <table className="w-full text-left border-collapse">
            <thead className="bg-[#f3f5f8] text-[#5a6a82] text-xs uppercase tracking-wider font-semibold border-b border-[#e8ecf2]">
              <tr>
                <th className="p-4">Document</th>
                <th className="p-4">Project</th>
                <th className="p-4">Type</th>
                <th className="p-4">Upload Date</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e8ecf2]">
              {loadingData ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center">
                    <Loader2 className="w-6 h-6 animate-spin text-[#c4a55a] mx-auto mb-2" />
                    <p className="text-[#5a6a82] text-sm">
                      Loading documents...
                    </p>
                  </td>
                </tr>
              ) : filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center text-[#5a6a82]">
                    No documents found matching your filters.
                  </td>
                </tr>
              ) : (
                filteredDocs.map((doc) => (
                  <tr
                    key={doc.id}
                    className="hover:bg-[#f7f8fa] transition-colors"
                  >
                    <td className="p-4 align-middle">
                      <div className="flex items-center gap-3">
                        <div className="bg-[#1e3a5f]/10 p-2 rounded-lg text-[#1e3a5f]">
                          <FileText className="w-5 h-5" />
                        </div>
                        <span
                          className="font-semibold text-[#0f1d33] max-w-[200px] truncate"
                          title={doc.file_name}
                        >
                          {doc.file_name}
                        </span>
                      </div>
                    </td>
                    <td className="p-4 align-middle font-medium text-[#0f1d33]">
                      {doc.s_projects?.name || "Unknown"}
                    </td>
                    <td className="p-4 align-middle">
                      <span
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold capitalize ${
                          doc.document_type === "brochure"
                            ? "bg-emerald-50 text-emerald-600"
                            : doc.document_type === "layout"
                              ? "bg-purple-50 text-purple-600"
                              : "bg-amber-50 text-amber-600"
                        }`}
                      >
                        {doc.document_type.replace(
                          "linkdocument",
                          "Link Document",
                        )}
                      </span>
                    </td>
                    <td className="p-4 align-middle text-sm text-[#5a6a82]">
                      {new Date(doc.created_at).toLocaleDateString()}
                    </td>
                    <td className="p-4 align-middle text-right">
                      <div className="flex items-center justify-end gap-2">
                        <a
                          href={doc.file_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 text-[#1e3a5f] hover:bg-[#1e3a5f]/10 rounded transition-colors"
                          title="Download/View"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                        {canManage && (
                          <button
                            onClick={() =>
                              handleDelete(
                                doc.id,
                                doc.file_url,
                                doc.document_type,
                              )
                            }
                            className="p-1.5 text-red-500 hover:bg-red-50 rounded transition-colors"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isModalOpen && (
        <Modal
          title="Upload Document"
          icon={FileText}
          onClose={() => setIsModalOpen(false)}
        >
          <form onSubmit={handleUpload} className="p-6">
            {message?.type === "error" && <ErrorBanner text={message.text} />}

            <div className="mb-5">
              <label className="block text-sm font-semibold text-[#0f1d33] mb-2">
                Project <span className="text-red-500">*</span>
              </label>
              {projects.length === 0 ? (
                <div className="bg-amber-50 border border-amber-200 p-3 rounded-lg text-amber-800 text-sm">
                  No projects available. Please create a project first.
                </div>
              ) : (
                <select
                  required
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  className="w-full bg-[#f3f5f8] border border-[#e8ecf2] rounded-lg px-4 py-2.5 text-[#0f1d33] text-sm focus:outline-none focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]"
                >
                  <option value="" disabled>
                    Select a project
                  </option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="mb-5">
              <label className="block text-sm font-semibold text-[#0f1d33] mb-2">
                Document Type <span className="text-red-500">*</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                {["brochure", "layout", "linkdocument"].map((type) => (
                  <label
                    key={type}
                    className={`cursor-pointer border rounded-lg p-2 text-center text-xs font-semibold transition-colors ${documentType === type ? "border-[#1e3a5f] bg-[#1e3a5f]/5 text-[#1e3a5f]" : "border-[#e8ecf2] bg-white text-[#5a6a82] hover:bg-[#f3f5f8]"}`}
                  >
                    <input
                      type="radio"
                      name="docType"
                      value={type}
                      checked={documentType === type}
                      onChange={(e) => setDocumentType(e.target.value)}
                      className="sr-only"
                    />
                    <span className="capitalize">
                      {type.replace("linkdocument", "Link Doc")}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="mb-6">
              <label className="block text-sm font-semibold text-[#0f1d33] mb-2">
                File <span className="text-red-500">*</span>
              </label>
              <input
                type="file"
                required
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="w-full text-sm text-[#5a6a82] file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-[#f3f5f8] file:text-[#0f1d33] hover:file:bg-[#e8ecf2] file:cursor-pointer border border-[#e8ecf2] rounded-lg p-1.5"
              />
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 text-[#5a6a82] font-semibold hover:bg-[#f3f5f8] rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || projects.length === 0}
                className="bg-[#1e3a5f] text-white font-semibold rounded-lg px-6 py-2 flex items-center gap-2 hover:bg-[#0f1d33] transition-colors disabled:opacity-50"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  "Upload"
                )}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function Modal({
  title,
  icon: Icon,
  onClose,
  children,
  wide,
}: {
  title: string;
  icon: any;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm overflow-y-auto py-10">
      <div
        className={`bg-white rounded-xl shadow-2xl w-full ${wide ? "max-w-3xl" : "max-w-md"} overflow-hidden animate-in fade-in zoom-in-95 duration-200`}
      >
        <div className="flex items-center justify-between p-5 border-b border-[#e8ecf2] bg-[#f7f8fa]">
          <h3 className="text-lg font-bold text-[#0f1d33] flex items-center gap-2">
            <Icon className="w-5 h-5 text-[#1e3a5f]" />
            {title}
          </h3>
          <button
            onClick={onClose}
            className="text-[#5a6a82] hover:text-[#0f1d33] transition-colors rounded-full p-1 hover:bg-[#e8ecf2]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function MessageBanner({
  message,
}: {
  message: { type: "success" | "error"; text: string };
}) {
  return (
    <div
      className={`p-4 rounded-lg flex items-start gap-3 ${message.type === "success" ? "bg-emerald-50 border border-emerald-100" : "bg-red-50 border border-red-100"}`}
    >
      {message.type === "success" ? (
        <CheckCircle2 className="w-5 h-5 text-emerald-600 mt-0.5" />
      ) : (
        <AlertCircle className="w-5 h-5 text-red-600 mt-0.5" />
      )}
      <p
        className={`text-sm font-medium ${message.type === "success" ? "text-emerald-800" : "text-red-800"}`}
      >
        {message.text}
      </p>
    </div>
  );
}

function ErrorBanner({ text }: { text: string }) {
  return (
    <div className="mb-4 p-3 bg-red-50 border border-red-100 rounded-lg flex items-start gap-2">
      <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
      <p className="text-sm text-red-800">{text}</p>
    </div>
  );
}
