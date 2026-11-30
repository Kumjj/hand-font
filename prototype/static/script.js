async function requestJson(url, options = {}) {
    const response = await fetch(url, {
        headers: { "Content-Type": "application/json" },
        ...options,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(data.detail || "요청 처리 중 오류가 발생했습니다.");
    }
    return data;
}

function showMessage(el, text, isError = false) {
    if (!el) return;
    el.textContent = text;
    el.className = isError ? "message error" : "message";
}

function renderBlockBody(bodyEl, block) {
    const text = block.content || "";
    if (block.type === "math" && window.katex) {
        window.katex.render(text, bodyEl, { throwOnError: false });
        return;
    }
    bodyEl.textContent = text;
}

const logoutBtn = document.getElementById("logout-btn");
if (logoutBtn) {
    logoutBtn.onclick = async () => {
        await requestJson("/api/logout", { method: "POST" });
        window.location.href = "/login";
    };
}

const registerForm = document.getElementById("register-form");
if (registerForm) {
    registerForm.onsubmit = async (e) => {
        e.preventDefault();
        const msg = document.getElementById("auth-message");
        const usernameVal = document.getElementById("username").value;
        const passwordVal = document.getElementById("password").value;
        try {
            await requestJson("/api/register", {
                method: "POST",
                body: JSON.stringify({ username: usernameVal, password: passwordVal }),
            });
            showMessage(msg, "회원가입 완료. 로그인 페이지로 이동합니다.");
            setTimeout(() => {
                window.location.href = "/login";
            }, 600);
        } catch (err) {
            showMessage(msg, err.message, true);
        }
    };
}

const loginForm = document.getElementById("login-form");
if (loginForm) {
    loginForm.onsubmit = async (e) => {
        e.preventDefault();
        const msg = document.getElementById("auth-message");
        const usernameVal = document.getElementById("username").value;
        const passwordVal = document.getElementById("password").value;
        try {
            await requestJson("/api/login", {
                method: "POST",
                body: JSON.stringify({ username: usernameVal, password: passwordVal }),
            });
            window.location.href = "/notes";
        } catch (err) {
            showMessage(msg, err.message, true);
        }
    };
}

const mainEl = document.querySelector("main[data-page]");
const currentPage = mainEl ? mainEl.dataset.page : "";

if (currentPage === "notes") {
    const notesListEl = document.getElementById("notes-list");
    const categoryTabsEl = document.getElementById("category-tabs");
    const catSelectEl = document.getElementById("new-note-category-select");
    const customCatInput = document.getElementById("new-note-subject");
    const templatesListEl = document.getElementById("templates-list");
    const msgEl = document.getElementById("notes-message");

    let allNotes = [];
    let selectedCategory = "__ALL__";

    function getCategory(note) {
        if (note.subject && note.subject.trim()) {
            return note.subject.trim();
        }
        return "기타";
    }

    function getCategoryList(notes) {
        const list = ["기타"];
        for (const note of notes) {
            const cat = getCategory(note);
            if (!list.includes(cat)) {
                list.push(cat);
            }
        }
        return list;
    }

    function countByCategory(notes, cat) {
        let count = 0;
        for (const note of notes) {
            if (getCategory(note) === cat) {
                count += 1;
            }
        }
        return count;
    }

    function renderNotes() {
        const categories = getCategoryList(allNotes);

        catSelectEl.innerHTML = "";
        for (const cat of categories) {
            const opt = document.createElement("option");
            opt.value = cat;
            opt.textContent = cat;
            catSelectEl.appendChild(opt);
        }
        const customOpt = document.createElement("option");
        customOpt.value = "__custom__";
        customOpt.textContent = "+ 새 카테고리 직접 입력";
        catSelectEl.appendChild(customOpt);

        if (selectedCategory !== "__ALL__" && categories.includes(selectedCategory)) {
            catSelectEl.value = selectedCategory;
        } else {
            catSelectEl.value = "기타";
        }
        customCatInput.classList.add("hidden");
        customCatInput.value = "";
        catSelectEl.classList.remove("hidden");

        categoryTabsEl.innerHTML = "";
        const allBtn = document.createElement("button");
        allBtn.type = "button";
        allBtn.className = selectedCategory === "__ALL__" ? "cat-tab active" : "cat-tab";
        allBtn.textContent = `전체 (${allNotes.length})`;
        allBtn.onclick = () => {
            selectedCategory = "__ALL__";
            renderNotes();
        };
        categoryTabsEl.appendChild(allBtn);

        for (const cat of categories) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = selectedCategory === cat ? "cat-tab active" : "cat-tab";
            btn.textContent = `${cat} (${countByCategory(allNotes, cat)})`;
            btn.onclick = () => {
                selectedCategory = cat;
                renderNotes();
            };
            categoryTabsEl.appendChild(btn);
        }

        notesListEl.innerHTML = "";
        let shown = 0;
        for (const note of allNotes) {
            const cat = getCategory(note);
            if (selectedCategory !== "__ALL__" && cat !== selectedCategory) {
                continue;
            }
            shown += 1;
            const row = document.createElement("div");
            row.className = "item-row";
            row.innerHTML = `
                <div>
                    <strong>${note.title}</strong>
                    <div class="item-meta">카테고리: ${cat} | 수정: ${note.updated_at}</div>
                </div>
                <div class="actions">
                    <a href="/editor/${note.id}" class="btn btn-primary">열기</a>
                    <button type="button" class="btn btn-danger" data-del-note="${note.id}">삭제</button>
                </div>
            `;
            notesListEl.appendChild(row);
        }
        if (shown === 0) {
            notesListEl.innerHTML = "<p class='item-meta'>저장된 노트가 없습니다.</p>";
        }
    }

    async function loadNotes() {
        const data = await requestJson("/api/notes");
        allNotes = data.notes || [];
        renderNotes();
    }

    async function loadTemplates() {
        const data = await requestJson("/api/templates");
        const items = data.templates || [];
        templatesListEl.innerHTML = "";
        if (items.length === 0) {
            templatesListEl.innerHTML = "<p class='item-meta'>저장된 템플릿이 없습니다.</p>";
            return;
        }
        for (const tpl of items) {
            const row = document.createElement("div");
            row.className = "item-row";
            row.innerHTML = `
                <div>
                    <strong>${tpl.name}</strong>
                    <div class="item-meta">ID: ${tpl.id}</div>
                </div>
                <div class="actions">
                    <button type="button" class="btn btn-secondary" data-rename-tpl="${tpl.id}" data-name="${tpl.name}">이름 수정</button>
                    <button type="button" class="btn btn-danger" data-del-tpl="${tpl.id}">삭제</button>
                </div>
            `;
            templatesListEl.appendChild(row);
        }
    }

    catSelectEl.onchange = () => {
        if (catSelectEl.value === "__custom__") {
            catSelectEl.classList.add("hidden");
            customCatInput.classList.remove("hidden");
            customCatInput.focus();
        }
    };

    customCatInput.onkeydown = (e) => {
        if (e.key === "Escape") {
            customCatInput.classList.add("hidden");
            customCatInput.value = "";
            catSelectEl.value = "기타";
            catSelectEl.classList.remove("hidden");
        }
    };

    document.getElementById("create-note-form").onsubmit = async (e) => {
        e.preventDefault();
        const title = document.getElementById("new-note-title").value.trim();
        let subject = catSelectEl.value.trim();
        if (!customCatInput.classList.contains("hidden")) {
            subject = customCatInput.value.trim();
        }
        if (!subject) {
            subject = "기타";
        }
        try {
            const created = await requestJson("/api/notes", {
                method: "POST",
                body: JSON.stringify({ title, subject }),
            });
            window.location.href = `/editor/${created.id}`;
        } catch (err) {
            showMessage(msgEl, err.message, true);
        }
    };

    notesListEl.onclick = async (e) => {
        const id = e.target.dataset.delNote;
        if (!id) return;
        try {
            await requestJson(`/api/notes/${id}`, { method: "DELETE" });
            showMessage(msgEl, "노트가 삭제되었습니다.");
            await loadNotes();
        } catch (err) {
            showMessage(msgEl, err.message, true);
        }
    };

    templatesListEl.onclick = async (e) => {
        const delId = e.target.dataset.delTpl;
        if (delId) {
            await requestJson(`/api/templates/${delId}`, { method: "DELETE" });
            showMessage(msgEl, "템플릿이 삭제되었습니다.");
            await loadTemplates();
            return;
        }
        const renameId = e.target.dataset.renameTpl;
        if (renameId) {
            const nextName = prompt("새 템플릿 이름:", e.target.dataset.name || "");
            if (!nextName || !nextName.trim()) return;
            await requestJson(`/api/templates/${renameId}`, {
                method: "PUT",
                body: JSON.stringify({ name: nextName.trim() }),
            });
            showMessage(msgEl, "템플릿 이름이 수정되었습니다.");
            await loadTemplates();
        }
    };

    loadNotes();
    loadTemplates();
}

if (currentPage === "editor") {
    const noteId = mainEl.dataset.noteId;
    const titleInput = document.getElementById("editor-title");
    const subjectInput = document.getElementById("editor-subject");
    const jsonTextarea = document.getElementById("editor-json");
    const canvasEl = document.getElementById("page-canvas");
    const canvasHeading = document.getElementById("canvas-heading");
    const togglePreviewBtn = document.getElementById("toggle-preview-btn");
    const msgEl = document.getElementById("editor-message");
    const templateSelect = document.getElementById("template-select");
    const inspectorEmpty = document.getElementById("block-inspector-empty");
    const inspectorEl = document.getElementById("block-inspector");

    const propType = document.getElementById("prop-type");
    const propContent = document.getElementById("prop-content");
    const propX = document.getElementById("prop-x");
    const propY = document.getElementById("prop-y");
    const propZ = document.getElementById("prop-z");
    const propConfWrap = document.getElementById("prop-conf-wrap");
    const propConfText = document.getElementById("prop-conf-text");
    const propConfFill = document.getElementById("prop-conf-fill");
    const aiProgressWrap = document.getElementById("ai-progress-wrap");
    const aiProgressText = document.getElementById("ai-progress-text");
    const aiProgressFill = document.getElementById("ai-progress-fill");

    let docData = { title: "", subject: "", page: { width: 210, height: 297, unit: "mm" }, blocks: [] };
    let selectedIds = [];
    let isPreviewMode = false;

    function syncJson() {
        docData.title = titleInput.value.trim();
        docData.subject = subjectInput.value.trim();
        jsonTextarea.value = JSON.stringify(docData, null, 2);
    }

    function findBlockById(id) {
        for (const block of docData.blocks || []) {
            if (block.id === id) {
                return block;
            }
        }
        return null;
    }

    function selectSingleOrGroup(block) {
        selectedIds = [];
        for (const item of docData.blocks || []) {
            if (item.id === block.id || (block.groupId && item.groupId === block.groupId)) {
                selectedIds.push(item.id);
            }
        }
    }

    function toggleSelectBlock(block) {
        const groupIds = [];
        for (const item of docData.blocks || []) {
            if (item.id === block.id || (block.groupId && item.groupId === block.groupId)) {
                groupIds.push(item.id);
            }
        }
        const alreadySelected = selectedIds.includes(block.id);
        if (alreadySelected) {
            selectedIds = selectedIds.filter((id) => !groupIds.includes(id));
        } else {
            for (const id of groupIds) {
                if (!selectedIds.includes(id)) {
                    selectedIds.push(id);
                }
            }
        }
    }

    function renderInspector() {
        const block = selectedIds.length > 0 ? findBlockById(selectedIds[0]) : null;
        if (!block || isPreviewMode) {
            inspectorEmpty.classList.remove("hidden");
            inspectorEl.classList.add("hidden");
            return;
        }
        inspectorEmpty.classList.add("hidden");
        inspectorEl.classList.remove("hidden");
        propType.value = block.type || "text";
        propContent.value = block.content || "";
        propX.value = block.x ?? 0.1;
        propY.value = block.y ?? 0.1;
        propZ.value = block.zIndex ?? 1;
        if (typeof block.confidence === "number") {
            const pct = Math.round(block.confidence * 100);
            propConfWrap.classList.remove("hidden");
            propConfText.textContent = pct + "%";
            propConfFill.style.width = pct + "%";
        } else {
            propConfWrap.classList.add("hidden");
        }
    }

    function renderCanvas() {
        canvasEl.classList.toggle("preview-mode", isPreviewMode);
        canvasEl.innerHTML = "";

        for (const b of docData.blocks || []) {
            const el = document.createElement("div");
            el.dataset.blockId = b.id;
            el.className = "canvas-block type-" + (b.type || "text");
            if (!isPreviewMode && selectedIds.includes(b.id)) {
                el.classList.add("selected");
            }
            el.style.left = ((b.x ?? 0.1) * 100) + "%";
            el.style.top = ((b.y ?? 0.1) * 100) + "%";
            el.style.zIndex = b.zIndex ?? 1;

            const tag = document.createElement("div");
            tag.className = "block-tag";
            tag.textContent = b.groupId ? (b.type || "text") + " [G]" : (b.type || "text");

            const body = document.createElement("div");
            renderBlockBody(body, b);

            el.appendChild(tag);
            el.appendChild(body);

            if (!isPreviewMode) {
                el.onmousedown = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.ctrlKey || e.metaKey) {
                        toggleSelectBlock(b);
                    } else if (!selectedIds.includes(b.id)) {
                        selectSingleOrGroup(b);
                    }
                    renderInspector();

                    const rect = canvasEl.getBoundingClientRect();
                    const startX = e.clientX;
                    const startY = e.clientY;

                    const movingBlocks = [];
                    for (const item of docData.blocks || []) {
                        if (selectedIds.includes(item.id)) {
                            movingBlocks.push({ item: item, ox: item.x ?? 0.1, oy: item.y ?? 0.1 });
                        }
                    }

                    function onMove(ev) {
                        const dx = (ev.clientX - startX) / rect.width;
                        const dy = (ev.clientY - startY) / rect.height;
                        for (const entry of movingBlocks) {
                            const item = entry.item;
                            const targetEl = canvasEl.querySelector('[data-block-id="' + item.id + '"]');
                            const wRatio = targetEl ? Math.min(0.95, targetEl.offsetWidth / rect.width) : 0.1;
                            const hRatio = targetEl ? Math.min(0.95, targetEl.offsetHeight / rect.height) : 0.05;
                            item.x = Math.max(0, Math.min(1 - wRatio, Number((entry.ox + dx).toFixed(3))));
                            item.y = Math.max(0, Math.min(1 - hRatio, Number((entry.oy + dy).toFixed(3))));
                            if (targetEl) {
                                targetEl.style.left = (item.x * 100) + "%";
                                targetEl.style.top = (item.y * 100) + "%";
                            }
                        }
                        if (selectedIds.length > 0) {
                            const first = findBlockById(selectedIds[0]);
                            if (first) {
                                propX.value = first.x;
                                propY.value = first.y;
                            }
                        }
                        syncJson();
                    }

                    function onUp() {
                        window.removeEventListener("mousemove", onMove);
                        window.removeEventListener("mouseup", onUp);
                        renderCanvas();
                    }

                    window.addEventListener("mousemove", onMove);
                    window.addEventListener("mouseup", onUp);
                };
            }

            canvasEl.appendChild(el);
        }
    }

    canvasEl.onmousedown = (e) => {
        if (isPreviewMode) return;
        e.preventDefault();
        const rect = canvasEl.getBoundingClientRect();
        const startX = e.clientX - rect.left;
        const startY = e.clientY - rect.top;
        const keepPrev = e.ctrlKey || e.metaKey;
        const baseSelected = keepPrev ? [...selectedIds] : [];

        if (!keepPrev) {
            selectedIds = [];
        }

        const boxEl = document.createElement("div");
        boxEl.className = "selection-box";
        boxEl.style.left = startX + "px";
        boxEl.style.top = startY + "px";
        boxEl.style.width = "0px";
        boxEl.style.height = "0px";
        canvasEl.appendChild(boxEl);

        let moved = false;

        function onMove(ev) {
            const curX = Math.max(0, Math.min(rect.width, ev.clientX - rect.left));
            const curY = Math.max(0, Math.min(rect.height, ev.clientY - rect.top));
            const left = Math.min(startX, curX);
            const top = Math.min(startY, curY);
            const width = Math.abs(curX - startX);
            const height = Math.abs(curY - startY);
            if (width > 3 || height > 3) {
                moved = true;
            }
            boxEl.style.left = left + "px";
            boxEl.style.top = top + "px";
            boxEl.style.width = width + "px";
            boxEl.style.height = height + "px";
        }

        function onUp(ev) {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
            if (moved) {
                const curX = Math.max(0, Math.min(rect.width, ev.clientX - rect.left));
                const curY = Math.max(0, Math.min(rect.height, ev.clientY - rect.top));
                const selLeft = Math.min(startX, curX);
                const selTop = Math.min(startY, curY);
                const selRight = Math.max(startX, curX);
                const selBottom = Math.max(startY, curY);

                const nextIds = [...baseSelected];
                const blockEls = canvasEl.querySelectorAll(".canvas-block");
                for (const el of blockEls) {
                    const bRect = el.getBoundingClientRect();
                    const bLeft = bRect.left - rect.left;
                    const bTop = bRect.top - rect.top;
                    const bRight = bLeft + bRect.width;
                    const bBottom = bTop + bRect.height;
                    const overlaps = !(bRight < selLeft || bLeft > selRight || bBottom < selTop || bTop > selBottom);
                    if (overlaps && el.dataset.blockId && !nextIds.includes(el.dataset.blockId)) {
                        nextIds.push(el.dataset.blockId);
                    }
                }
                selectedIds = nextIds;
            }
            boxEl.remove();
            renderInspector();
            renderCanvas();
        }

        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
    };

    function onInspectorInput() {
        const block = selectedIds.length > 0 ? findBlockById(selectedIds[0]) : null;
        if (!block) return;
        block.type = propType.value;
        block.content = propContent.value;
        block.x = Number(propX.value) || 0;
        block.y = Number(propY.value) || 0;
        const nextZ = parseInt(propZ.value, 10) || 1;
        block.zIndex = nextZ;
        if (block.groupId) {
            for (const item of docData.blocks || []) {
                if (item.groupId === block.groupId) {
                    item.zIndex = nextZ;
                }
            }
        }
        syncJson();
        renderCanvas();
    }

    propType.addEventListener("input", onInspectorInput);
    propContent.addEventListener("input", onInspectorInput);
    propX.addEventListener("input", onInspectorInput);
    propY.addEventListener("input", onInspectorInput);
    propZ.addEventListener("input", onInspectorInput);

    window.addEventListener("keydown", (e) => {
        const activeTag = document.activeElement ? document.activeElement.tagName : "";
        if (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") {
            return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
            e.preventDefault();
            selectedIds = (docData.blocks || []).map((b) => b.id);
            renderInspector();
            renderCanvas();
            return;
        }
        if (e.key.toLowerCase() === "g" && (e.ctrlKey || e.metaKey || e.altKey)) {
            e.preventDefault();
            if (selectedIds.length === 0) return;
            if (e.altKey) {
                for (const id of selectedIds) {
                    const b = findBlockById(id);
                    if (b) {
                        b.groupId = "";
                        if (b.origZIndex !== undefined) {
                            b.zIndex = b.origZIndex;
                            delete b.origZIndex;
                        }
                    }
                }
                showMessage(msgEl, "그룹을 해제하고 원래 레이어 순서를 복원했습니다. (Alt+G)");
            } else {
                const gid = "g_" + Date.now();
                let groupZ = 1;
                for (const id of selectedIds) {
                    const b = findBlockById(id);
                    if (b && (b.zIndex ?? 1) > groupZ) {
                        groupZ = b.zIndex ?? 1;
                    }
                }
                for (const id of selectedIds) {
                    const b = findBlockById(id);
                    if (b) {
                        if (b.origZIndex === undefined) {
                            b.origZIndex = b.zIndex ?? 1;
                        }
                        b.groupId = gid;
                        b.zIndex = groupZ;
                    }
                }
                showMessage(msgEl, selectedIds.length + "개 블록을 그룹으로 묶었습니다. (Ctrl+G)");
            }
            syncJson();
            renderInspector();
            renderCanvas();
        }
    });

    document.getElementById("delete-block-btn").onclick = () => {
        docData.blocks = docData.blocks.filter((b) => !selectedIds.includes(b.id));
        selectedIds = [];
        syncJson();
        renderInspector();
        renderCanvas();
    };

    togglePreviewBtn.onclick = () => {
        isPreviewMode = !isPreviewMode;
        togglePreviewBtn.textContent = isPreviewMode ? "편집 모드로 돌아가기" : "노트 미리보기";
        canvasHeading.textContent = isPreviewMode ? "노트 미리보기 (A4 / LaTeX 렌더링)" : "페이지 캔버스 (블록 드래그 이동)";
        renderInspector();
        renderCanvas();
    };

    const aiBtn = document.getElementById("ai-placeholder-btn");
    const aiInput = document.getElementById("ai-image-input");
    const aiPreviewCard = document.getElementById("ai-preview-card");
    const aiPreviewImg = document.getElementById("ai-preview-img");
    const aiPreviewName = document.getElementById("ai-preview-name");
    const aiPreviewClose = document.getElementById("ai-preview-close");
    let aiPreviewUrl = null;
    let aiPreviewTimer = null;

    function hideAiPreview() {
        if (aiPreviewTimer) {
            clearTimeout(aiPreviewTimer);
            aiPreviewTimer = null;
        }
        aiPreviewCard.classList.add("hidden");
        if (aiPreviewUrl) {
            URL.revokeObjectURL(aiPreviewUrl);
            aiPreviewUrl = null;
        }
    }

    aiPreviewClose.onclick = hideAiPreview;

    aiBtn.onclick = () => {
        aiInput.click();
    };

    aiInput.onchange = async () => {
        const file = aiInput.files[0];
        if (!file) return;
        hideAiPreview();
        aiPreviewUrl = URL.createObjectURL(file);
        aiPreviewImg.src = aiPreviewUrl;
        aiPreviewName.textContent = file.name;
        aiPreviewCard.classList.remove("hidden");

        const formData = new FormData();
        formData.append("file", file);
        showMessage(msgEl, "AI가 필기 이미지를 분석 중입니다...");
        aiProgressWrap.classList.remove("hidden");
        let pct = 15;
        aiProgressText.textContent = pct + "%";
        aiProgressFill.style.width = pct + "%";
        const timer = setInterval(() => {
            if (pct < 90) {
                pct += 10;
                aiProgressText.textContent = pct + "%";
                aiProgressFill.style.width = pct + "%";
            }
        }, 400);
        try {
            const response = await fetch("/api/analyze", { method: "POST", body: formData });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(data.detail || "분석 중 오류가 발생했습니다.");
            }
            clearInterval(timer);
            aiProgressText.textContent = "100%";
            aiProgressFill.style.width = "100%";
            const newBlocks = data.blocks || [];
            for (const b of newBlocks) {
                docData.blocks.push(b);
            }
            syncJson();
            renderCanvas();
            showMessage(msgEl, `AI 분석 완료: ${newBlocks.length}개 블록이 추가되었습니다.`);
        } catch (err) {
            clearInterval(timer);
            aiProgressWrap.classList.add("hidden");
            showMessage(msgEl, err.message, true);
        }
        aiPreviewTimer = setTimeout(hideAiPreview, 6000);
        aiInput.value = "";
    };

    document.getElementById("apply-json-btn").onclick = () => {
        try {
            docData = JSON.parse(jsonTextarea.value);
            if (!Array.isArray(docData.blocks)) docData.blocks = [];
            selectedIds = [];
            renderInspector();
            renderCanvas();
            showMessage(msgEl, "JSON 데이터를 반영했습니다.");
        } catch {
            showMessage(msgEl, "유효한 JSON 형식이 아닙니다.", true);
        }
    };

    document.getElementById("save-note-btn").onclick = async () => {
        try {
            syncJson();
            const updated = await requestJson(`/api/notes/${noteId}`, {
                method: "PUT",
                body: JSON.stringify({
                    title: titleInput.value.trim(),
                    subject: subjectInput.value.trim(),
                    content: docData,
                }),
            });
            docData = updated.content;
            syncJson();
            showMessage(msgEl, `노트가 저장되었습니다. (${updated.updated_at})`);
        } catch (err) {
            showMessage(msgEl, err.message, true);
        }
    };

    document.getElementById("save-template-btn").onclick = async () => {
        const name = document.getElementById("template-name-input").value.trim();
        if (!name) {
            showMessage(msgEl, "템플릿 이름을 입력해주세요.", true);
            return;
        }
        try {
            syncJson();
            let targetBlocks = docData.blocks || [];
            if (selectedIds.length > 0) {
                targetBlocks = targetBlocks.filter((b) => selectedIds.includes(b.id));
            }
            const templateContent = {
                ...docData,
                blocks: targetBlocks,
            };
            await requestJson("/api/templates", {
                method: "POST",
                body: JSON.stringify({ name, content: templateContent }),
            });
            document.getElementById("template-name-input").value = "";
            showMessage(msgEl, `템플릿이 저장되었습니다. (${targetBlocks.length}개 블록)`);
            loadTemplateOptions();
        } catch (err) {
            showMessage(msgEl, err.message, true);
        }
    };

    document.getElementById("load-template-btn").onclick = async () => {
        if (!templateSelect.value) {
            showMessage(msgEl, "불러올 템플릿을 선택해주세요.", true);
            return;
        }
        try {
            const tpl = await requestJson(`/api/templates/${templateSelect.value}`);
            const tplBlocks = tpl.content.blocks || [];
            const groupName = "g_" + Date.now();
            selectedIds = [];
            for (let i = 0; i < tplBlocks.length; i++) {
                const copy = {
                    ...tplBlocks[i],
                    id: (tplBlocks[i].id || "block") + "_" + Date.now() + "_" + i,
                    groupId: groupName,
                };
                docData.blocks.push(copy);
                selectedIds.push(copy.id);
            }
            syncJson();
            renderInspector();
            renderCanvas();
            showMessage(msgEl, "템플릿을 그룹으로 기존 작업 공간 위에 불러왔습니다.");
        } catch (err) {
            showMessage(msgEl, err.message, true);
        }
    };

    async function loadTemplateOptions() {
        const data = await requestJson("/api/templates");
        templateSelect.innerHTML = "<option value=''>불러올 템플릿 선택</option>";
        for (const tpl of data.templates || []) {
            const opt = document.createElement("option");
            opt.value = tpl.id;
            opt.textContent = tpl.name;
            templateSelect.appendChild(opt);
        }
    }

    async function initEditor() {
        try {
            const note = await requestJson(`/api/notes/${noteId}`);
            titleInput.value = note.title;
            subjectInput.value = note.subject || "";
            docData = note.content || { page: { width: 210, height: 297, unit: "mm" }, blocks: [] };
            if (!Array.isArray(docData.blocks)) docData.blocks = [];
            syncJson();
            renderInspector();
            renderCanvas();
            loadTemplateOptions();
        } catch (err) {
            showMessage(msgEl, err.message, true);
        }
    }

    initEditor();
}
