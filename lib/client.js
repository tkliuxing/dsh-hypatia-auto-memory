window.__ModuleLoader__.load({
	id: "dsh-hypatia-auto-memory",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		let react_jsx_runtime = require("react/jsx-runtime");
		// src/client/consolidation-models.ts
		/** Stable opaque key for one exact route. */
		function consolidationModelKey(route) {
			return `${route.provider}\0${route.model}`;
		}
		/**
		* Move one entry of the priority list, returning a new array.
		*
		* The stored `consolidation.models` array IS the priority order, so this is the
		* only thing a reorder has to do: reorder the array. `to` is clamped instead of
		* rejected, so a click that cannot move anything (the first row's "up") is a
		* no-op rather than an error. A no-op returns the ORIGINAL reference, which lets
		* a caller use identity to skip the state update.
		*
		* @param models - Priority-ordered routes; not mutated.
		* @param from - Index to move.
		* @param to - Target index, clamped into `models`.
		*/
		function moveConsolidationModel(models, from, to) {
			if (!Number.isInteger(from) || from < 0 || from >= models.length) return models;
			if (!Number.isFinite(to)) return models;
			const target = Math.min(Math.max(0, Math.trunc(to)), models.length - 1);
			if (target === from) return models;
			const next = [...models];
			const [moved] = next.splice(from, 1);
			next.splice(target, 0, moved);
			return next;
		}
		/**
		* The stored routes in their configured (priority) order, each resolved to its
		* catalog entry for a display name, an availability flag and the reasoning
		* levels the route declares.
		*
		* `consolidationModelCandidates` already guarantees every stored route appears —
		* taken from the catalog, or appended as unavailable — so the candidate list is
		* a lookup table for this. A route that somehow is not in it is still shown,
		* named by its raw ids and marked unavailable, because dropping it from the
		* priority list would hide a configured route from the only UI that can remove
		* it.
		*
		* `reasoningEffort` is taken from the STORED route, never from the catalog: the
		* catalog describes what a model can do, the stored route is what the user chose.
		*/
		function orderedConsolidationModels(stored, candidates) {
			const byKey = new Map(candidates.map((candidate) => [candidate.key, candidate]));
			return stored.map((route) => {
				const key = consolidationModelKey(route);
				return {
					...byKey.get(key) ?? {
						...route,
						key,
						providerName: route.provider,
						modelName: route.model,
						available: false,
						selected: true
					},
					reasoningEffort: route.reasoningEffort
				};
			});
		}
		/**
		* The thinking-level options for one route, in the order they are offered.
		*
		* Two rules, both about not inventing a vocabulary this plugin does not own:
		*
		* - The list comes from the route's own declared `efforts`, in the adapter's
		*   preferred order, labelled with the adapter's own names. Nothing is
		*   hard-coded — the ids are opaque, and a level one adapter accepts is not one
		*   another does.
		* - "Follow the purpose policy" (`undefined`) is always first and is what an
		*   absent field stores. It is NOT the same as the adapter's `defaultEffort`:
		*   omitting the field lets the plugin's own per-purpose policy apply, which for
		*   extraction and adjudication means asking for no reasoning at all.
		*
		* A stored value the route no longer declares is appended and flagged rather
		* than dropped, so the card can show what is actually configured instead of
		* silently rewriting it — and so a route whose catalog entry disappeared still
		* displays its setting.
		*
		* @param reasoning - The route's catalog metadata; absent when the catalog does
		* not advertise the route, or the model declares no reasoning control.
		* @param stored - The configured value, if any.
		*/
		function reasoningEffortChoices(reasoning, stored) {
			const efforts = Array.isArray(reasoning?.efforts) ? reasoning.efforts : [];
			const choices = [{
				key: "purpose",
				effort: void 0
			}];
			for (const effort of efforts) {
				const id = typeof effort?.id === "string" ? effort.id : "";
				if (id === "") continue;
				const name = typeof effort.name === "string" && effort.name !== "" ? effort.name : id;
				choices.push({
					key: `effort:${id}`,
					effort: id,
					name
				});
			}
			const value = typeof stored === "string" ? stored.trim() : "";
			if (value !== "" && !efforts.some((effort) => effort?.id === value)) choices.push({
				key: `stale:${value}`,
				effort: value,
				stale: true
			});
			return choices;
		}
		/**
		* Join the live model directory with selected routes that disappeared from it.
		* Disappeared routes remain visible so users can remove them deliberately.
		*/
		function consolidationModelCandidates(groups, stored, selected) {
			const storedByKey = new Map(stored.map((route) => [consolidationModelKey(route), route]));
			const candidates = groups.flatMap((group) => group.models.map((model) => {
				const route = {
					provider: group.id,
					model: model.id
				};
				const key = consolidationModelKey(route);
				storedByKey.delete(key);
				return {
					...route,
					key,
					providerName: group.name,
					modelName: model.name,
					available: true,
					selected: selected.has(key),
					...model.reasoning === void 0 ? {} : { reasoning: model.reasoning }
				};
			}));
			for (const route of storedByKey.values()) {
				const key = consolidationModelKey(route);
				candidates.push({
					...route,
					key,
					providerName: route.provider,
					modelName: route.model,
					available: false,
					selected: selected.has(key)
				});
			}
			return candidates;
		}
		/**
		* Every shelf the dropdown offers: the listing, plus the stored and composed
		* values when the listing does not carry them, so the current choice always
		* renders and never silently changes to the first option.
		* @param shelves - the Host's listing.
		* @param keep - values that must stay selectable (current draft, stored, composed).
		* @returns options, listed shelves first in listing order.
		*/
		function shelfChoices(shelves, keep) {
			const choices = shelves.map((shelf) => ({
				...shelf,
				listed: true
			}));
			for (const name of keep) {
				if (name === "" || choices.some((choice) => choice.name === name)) continue;
				choices.push({
					name,
					path: "",
					connected: false,
					listed: false
				});
			}
			return choices;
		}
		// \0dsh-hypatia-css:/Users/baihaoran/Code/github.com/tkliuxing/dsh-hypatia-auto-memory/src/client/SettingsCard.module.css.mjs
		const css$2 = ".MMni7a_card{border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-2);--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}.MMni7a_header{align-items:center;gap:12px;padding:12px 16px;display:flex}.MMni7a_toggle{min-width:0;color:inherit;font:inherit;text-align:left;cursor:pointer;background:0 0;border:0;flex:1;align-items:center;gap:8px;padding:0;display:flex}.MMni7a_toggle:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}.MMni7a_toggle>.MMni7a_chevron{transform:rotate(-90deg)}.MMni7a_toggle[aria-expanded=true]>.MMni7a_chevron{transform:none}.MMni7a_chevron{color:var(--dsw-alias-label-tertiary);flex:none}.MMni7a_sectionName{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:500;line-height:20px}.MMni7a_headText{flex-direction:column;flex:1;gap:4px;min-width:0;display:flex}.MMni7a_name{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:500;line-height:20px}.MMni7a_description{color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1.5}.MMni7a_pending,.MMni7a_failedPill{corner-shape:round;background:var(--dsw-alias-bg-module-platform);white-space:nowrap;border-radius:999px;flex:none;padding:1px 8px;font-size:11px;font-weight:500;line-height:17px}.MMni7a_pending{color:var(--dsw-alias-label-secondary)}.MMni7a_failedPill{color:var(--dsw-alias-state-error-primary)}.MMni7a_body{border-top:.5px solid var(--dsw-alias-border-l2);margin:0 16px;padding-bottom:8px}.MMni7a_body[hidden]{display:none}.MMni7a_status,.MMni7a_hint,.MMni7a_advancedHint{color:var(--dsw-alias-label-tertiary);margin:0;font-size:12px;line-height:1.5}.MMni7a_status{padding:12px 16px}.MMni7a_field{gap:6px;padding:12px 0;display:grid}.MMni7a_field+.MMni7a_field,.MMni7a_field+.MMni7a_group,.MMni7a_group+.MMni7a_field{border-top:.5px solid var(--dsw-alias-border-l2)}.MMni7a_group{padding:12px 0}.MMni7a_groupTitle{color:var(--dsw-alias-label-primary);margin:0;font-size:13px;font-weight:500;line-height:1.5}.MMni7a_limitsTitle{border-top:.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);margin:16px 0 0;padding-top:12px;font-size:13px;font-weight:500;line-height:1.5}.MMni7a_limitsTitle+.MMni7a_hint{margin-top:4px}.MMni7a_pairedFields{border-top:.5px solid var(--dsw-alias-border-l2)}.MMni7a_fieldHead{align-items:center;gap:8px;display:flex}.MMni7a_label{min-width:0;color:var(--dsw-alias-label-primary);flex:1;font-size:13px;font-weight:500;line-height:1.5}.MMni7a_reset{color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;background:0 0;border:0;padding:0;font-size:12px;line-height:1.5}.MMni7a_reset:hover:not(:disabled){color:var(--dsw-alias-label-primary)}.MMni7a_reset:disabled{cursor:default}.MMni7a_input{box-sizing:border-box;width:100%;min-width:0;display:flex}.MMni7a_select{box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);width:100%;min-width:0;height:32px;color:var(--dsw-alias-label-primary);font:inherit;background:0 0;padding:0 8px;font-size:13px}.MMni7a_select:disabled{opacity:.5}.MMni7a_select:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}.MMni7a_warning{color:var(--dsw-alias-state-error-primary);margin:0;font-size:12px;line-height:1.5}.MMni7a_pairedFields{grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin:4px 0;padding:4px 0;display:grid}.MMni7a_pairedFields .MMni7a_field{min-width:0}.MMni7a_modelSelection{gap:10px;padding:12px 0;display:grid}.MMni7a_notice{color:var(--dsw-alias-label-tertiary);margin:0;font-size:12px;line-height:1.5}.MMni7a_catalogError{color:var(--dsw-alias-state-error-primary);justify-content:space-between;align-items:center;gap:12px;font-size:12px;line-height:1.5;display:flex}.MMni7a_catalogError button{color:var(--dsw-alias-brand-primary);cursor:pointer;font:inherit;background:0 0;border:0;padding:0}.MMni7a_catalogError button:focus-visible,.MMni7a_reset:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}.MMni7a_models{border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-sm);gap:6px;min-width:0;max-height:280px;margin:0;padding:10px;display:grid;overflow:auto}.MMni7a_models legend{color:var(--dsw-alias-label-secondary);padding:0 4px;font-size:12px}.MMni7a_modelGroup{gap:6px;display:grid}.MMni7a_modelGroup+.MMni7a_modelGroup{border-top:.5px solid var(--dsw-alias-border-l3);margin-top:4px;padding-top:10px}.MMni7a_providerName{color:var(--dsw-alias-label-tertiary);padding:0 6px;font-size:11px;font-weight:500}.MMni7a_model{border-radius:var(--dsw-radius-xs);cursor:pointer;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:8px;min-width:0;padding:6px;display:grid}.MMni7a_model:hover{background:var(--dsw-alias-bg-layer-4)}.MMni7a_selectedRow{border-radius:var(--dsw-radius-xs);align-items:center;gap:8px;min-width:0;padding:6px;display:flex}.MMni7a_selectedRow:hover{background:var(--dsw-alias-bg-layer-4)}.MMni7a_order{min-width:16px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;text-align:right;font-size:11px}.MMni7a_selectedText{flex:auto;min-width:0}.MMni7a_effort{border:.5px solid var(--dsw-alias-border-l4);max-width:132px;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;background:0 0;border-radius:5px;flex:none;padding:2px 4px;font-size:12px}.MMni7a_effort:disabled{cursor:default;opacity:.5}.MMni7a_effort:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}.MMni7a_rowActions{align-items:center;gap:2px;display:flex}.MMni7a_move{border:.5px solid var(--dsw-alias-border-l4);width:22px;height:22px;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;background:0 0;border-radius:5px;padding:0;font-size:12px;line-height:1}.MMni7a_move:hover:not(:disabled){background:var(--dsw-alias-bg-layer-4);color:var(--dsw-alias-label-primary)}.MMni7a_move:disabled{cursor:default;opacity:.4}.MMni7a_move:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}.MMni7a_modelName,.MMni7a_route{text-overflow:ellipsis;white-space:nowrap;display:block;overflow:hidden}.MMni7a_modelName{color:var(--dsw-alias-label-primary);font-size:13px}.MMni7a_route{color:var(--dsw-alias-label-tertiary);margin-top:2px;font-size:11px}.MMni7a_unavailable{color:var(--dsw-alias-label-tertiary);font-size:11px}.MMni7a_advancedHint{border-top:.5px solid var(--dsw-alias-border-l2);padding-top:12px}@media (width<=480px){.MMni7a_pairedFields{grid-template-columns:minmax(0,1fr);gap:0}.MMni7a_pairedFields .MMni7a_field+.MMni7a_field{border-top:.5px solid var(--dsw-alias-border-l2)}}";
		const tagId$2 = "dsh-hypatia-auto-memory/SettingsCard.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$2) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-hypatia-auto-memory";
			tag.dataset.pluginCss = tagId$2;
			tag.textContent = css$2;
			document.head.appendChild(tag);
		}
		var SettingsCard_module_css_default = {
			"advancedHint": "MMni7a_advancedHint",
			"body": "MMni7a_body",
			"card": "MMni7a_card",
			"catalogError": "MMni7a_catalogError",
			"chevron": "MMni7a_chevron",
			"description": "MMni7a_description",
			"effort": "MMni7a_effort",
			"failedPill": "MMni7a_failedPill",
			"field": "MMni7a_field",
			"fieldHead": "MMni7a_fieldHead",
			"group": "MMni7a_group",
			"groupTitle": "MMni7a_groupTitle",
			"headText": "MMni7a_headText",
			"header": "MMni7a_header",
			"hint": "MMni7a_hint",
			"input": "MMni7a_input",
			"label": "MMni7a_label",
			"limitsTitle": "MMni7a_limitsTitle",
			"model": "MMni7a_model",
			"modelGroup": "MMni7a_modelGroup",
			"modelName": "MMni7a_modelName",
			"modelSelection": "MMni7a_modelSelection",
			"models": "MMni7a_models",
			"move": "MMni7a_move",
			"name": "MMni7a_name",
			"notice": "MMni7a_notice",
			"order": "MMni7a_order",
			"pairedFields": "MMni7a_pairedFields",
			"pending": "MMni7a_pending",
			"providerName": "MMni7a_providerName",
			"reset": "MMni7a_reset",
			"route": "MMni7a_route",
			"rowActions": "MMni7a_rowActions",
			"sectionName": "MMni7a_sectionName",
			"select": "MMni7a_select",
			"selectedRow": "MMni7a_selectedRow",
			"selectedText": "MMni7a_selectedText",
			"status": "MMni7a_status",
			"toggle": "MMni7a_toggle",
			"unavailable": "MMni7a_unavailable",
			"warning": "MMni7a_warning"
		};
		// src/client/locales.ts
		/** `hypatia-auto-memory` namespace dictionaries. */
		/** Dictionary namespace owned by this plugin. */
		const NS = "hypatia-auto-memory";
		/** Simplified Chinese dictionary and key source of truth. */
		const zh = {
			loading: "正在加载 {ns} 设置…",
			unavailable: "当前上下文不可用 {ns} 设置。",
			title: "Hypatia Auto Memory",
			description: "自动将对话轮次记录到 Hypatia，并在新内容足够多时通过独立模型路由进行后台整合。",
			configSection: "配置",
			enable: "启用自动记忆",
			autoApprove: "自动批准模型发起的 hypatia 命令",
			autoApproveHint: "仅限不含管道、重定向、命令串联的纯 hypatia 调用；插件自身的写入不经过此路径。关闭后模型每次检索都会弹出批准框。保存后采集器会自动重启以应用新值。",
			shelf: "记忆写入的 shelf",
			shelfHint: "插件的记录、整合与会话开始时的规则预加载都读写这个 shelf；不是 default 时，会话开头会提示模型为 hypatia 命令加上 --shelf。保存后采集器会自动重启，改写到新的 shelf。每个 shelf 的记录进度单独保存，切回原来的 shelf 会从上次的位置继续；切到新的 shelf 后，每个有活动的会话会把完整历史重新记录进去并整合一遍（会消耗模型调用）。列表来自 hypatia list，打开本页时按需读取。",
			shelfLoading: "正在读取 hypatia list…",
			shelfLoadFailed: "无法读取 shelf 列表。",
			shelfListingFailed: "hypatia list 执行失败，列表可能已过时：{message}",
			shelfDisconnected: "未连接",
			shelfOptionStatus: "（{status}）",
			shelfNotListed: "不在 hypatia list 中",
			shelfDisconnectedWarning: "shelf {shelf} 已注册但未连接，写入会失败。",
			shelfNotListedWarning: "hypatia 没有注册 shelf {shelf}，写入会失败；请先执行 hypatia connect <目录> --name {shelf}。",
			consolidationTitle: "整合候选模型",
			modelSelectionHint: "选择一个或多个模型并决定优先级。列表自上而下即优先级：每次整合先用最上面那条，该次尝试失败时，重试会依次降级到下一条（可用的备选条数受队列重试次数限制）。未选择时只记录对话，不执行整合。",
			modelCatalogLoading: "正在读取可用模型…",
			modelCatalogFailed: "无法读取可用模型。",
			modelCatalogPartial: "部分提供方未能返回模型目录。",
			modelCatalogEmpty: "当前没有可选择的模型。",
			selectedModels: "优先级顺序（自上而下）",
			selectedModelsEmpty: "还没有选择模型。",
			availableModels: "可选模型",
			unavailableModels: "不可用或未再声明的模型",
			modelUnavailable: "当前不可用",
			moveUp: "上移",
			moveDown: "下移",
			remove: "移除",
			reasoningEffort: "思考程度",
			reasoningFollowPurpose: "跟随用途策略",
			reasoningUnavailable: "该路由未声明思考档位，无法设置",
			reasoningStale: "该路由已不再声明",
			reasoningDefault: "未指定时该路由默认为：{effort}",
			reasoningBudgetHint: "思考程度决定该模型思考多久。选「跟随用途策略」时，摘要与裁决会尽量关闭思考（两者都是机械变换，思考只花掉输出预算），归档则沿用模型自己的默认档位。显式选了档位就会覆盖上述策略；非关闭档位与正文共用输出预算，插件会自动追加余量，但高强度档位仍建议同步调大输出预算。档位由模型自己声明，未声明的值会在调用时被忽略并记一条警告。",
			retry: "重试",
			checkEveryTurns: "两次整合至少间隔 N 轮",
			minNewTokens: "最小新增 token 数",
			cascadeBatchSize: "归档批量",
			dedupMaxDistance: "关联距离上限",
			cascadeHint: "每积累这么多同层摘要，就归档为上一层的一条；关联距离上限决定新记忆要多接近既有条目才值得判定关系。",
			limitsTitle: "单次整合体量",
			limitsHint: "输入预算决定送入模型的对话长度（超出部分截断保留最近内容）；输出预算需容纳摘要与全部工作单元，过小会导致整合失败。",
			maxInputTokens: "输入预算（token）",
			maxOutputTokens: "输出预算（token）",
			maxWorkUnitsPerRun: "每次最多提取工作单元数",
			recallPreload: "召回：会话开始时预加载规则与禁忌",
			advancedHint: "高级字段（二进制、收集器上限、队列调优）可在「设置 → 插件」的本插件页，或 profile patch 的 {ns} 条目 config 下编辑。",
			reset: "重置",
			save: "保存",
			saving: "保存中…",
			saveFailed: "保存失败：{message}",
			saveFailedShort: "保存失败",
			readOnly: "只读：当前上下文不可写入设置文档。",
			unsaved: "未保存",
			viewMemory: "记忆",
			memoryTitle: "本会话的记忆",
			memoryUpdatedAt: "状态更新于 {time}",
			memoryRefresh: "刷新",
			memoryLoading: "正在读取记忆状态…",
			memoryNoSnapshot: "插件还没有发布记忆状态。启用后完成一轮对话再回来看看。",
			memoryLoadFailed: "无法读取记忆状态：{message}",
			memoryUnknown: "这个会话还没有记忆记录。第一轮对话结束后会开始记录。",
			memoryLogged: "对话记录",
			memorySeqValue: "第 {seq} 条事件",
			memoryConsolidated: "摘要整合",
			memoryCaughtUp: "已结清",
			memoryBehind: "较记录落后 {behind} 条",
			memorySummarize: "立即整理",
			memorySummarizing: "整理中…",
			memorySummarizeHint: "不等阈值，立刻把这段尚未摘要的对话交给后台整合。已结清时按钮禁用但保留在原位，下次落后时不必重新找它。",
			memorySummarizeQueued: "已入队：将整理第 {from} – {to} 条事件；摘要在后台由插件的专用模型路由写入，不会占用本会话的上下文。",
			memorySummarizeEmpty: "已结清，没有需要整理的内容。",
			memorySummarizeBusy: "同样的区间已有一次整合在队列中，无需重复触发。",
			memorySummarizeDisabled: "整合功能已在设置中关闭。",
			memorySummarizeUnavailable: "整合不可用：当前组合没有挂载模型路由。",
			memorySummarizeUnknown: "这个会话已经不在内存中，无法整理。",
			memorySummarizeUnknownReason: "未能整理：{reason}",
			memorySummarizeFailed: "无法触发整理：{message}",
			memoryPending: "待整合内容",
			memoryPendingValue: "约 {tokens} token",
			memorySessionNode: "会话节点",
			memorySessionNodeYes: "已建立",
			memorySessionNodeNo: "未建立（宿主未提供会话摘要）",
			memoryBelongTo: "已链接消息",
			memoryBelongToValue: "{count} 条",
			memoryDeferred: "等待会话载入的任务",
			memoryFailedTitle: "失败任务",
			memoryFailedItem: "{kind} 连续失败 {attempts} 次",
			memoryContentTitle: "记忆内容",
			memoryContentFailed: "无法读取 shelf 中的记忆内容：{message}",
			memorySummariesTitle: "跨度摘要",
			memoryWorkUnitsTitle: "工作单元",
			memoryNoSummaries: "这个会话还没有产生摘要。整合运行后会出现在这里。",
			memoryNoWorkUnits: "这个会话还没有提炼出工作单元。",
			memoryCount: "显示 {shown} / 共 {total}",
			memoryTier: "{level} 级",
			memoryWorkUnit: "工作单元",
			memoryEntryExpand: "展开",
			memoryEntryCollapse: "收起",
			memoryEntryEmpty: "这条条目的正文为空，或已超过展示上限。",
			memoryCopyCode: "复制",
			memoryCopiedCode: "已复制",
			memoryFootnotes: "脚注",
			memoryTruncated: "内容超出展示上限，较早的条目或过长的正文已被截断。",
			memoryChipOn: "记忆：开",
			memoryChipOff: "记忆：关",
			memoryChipOnAria: "本会话长期记忆已开启，点击关闭",
			memoryChipOffAria: "本会话长期记忆已关闭，点击开启",
			memoryChipTitle: "会话级长期记忆开关：关闭后本会话不注入纪律、不自动记录、不预载规则/禁忌；已写入的记忆保留，手动调用 hypatia CLI 不受限。",
			memoryChipError: "切换失败",
			memoryHint: "诊断视图：原始 msg-* 对话正文不在此显示，需要时让 Agent 通过 hypatia 检索。状态每 5 秒重读一次；「状态更新于」是宿主最近一次看到这些状态发生变化的时间（首次读取也算一次），不变说明这段时间没有新进展。两个条数都按会话日志的事件序号计（含工具调用，不是消息条数），所以它们之差就是还没总结的部分。"
		};
		/** English dictionary checked against the Chinese key set. */
		const en = {
			loading: "Loading {ns} settings…",
			unavailable: "{ns} settings are not available in this context.",
			title: "Hypatia Auto Memory",
			description: "Auto-memory logs conversation turns into Hypatia and runs background consolidation on a dedicated model route.",
			configSection: "Configuration",
			enable: "Enable auto-memory",
			autoApprove: "Auto-approve the agent's own hypatia commands",
			autoApproveHint: "Only plain hypatia calls with no pipe, redirect or chaining; this plugin's own writes never take that path. With it off, every retrieval raises an approval prompt. Saving a change restarts the collector to apply it.",
			shelf: "Memory shelf",
			shelfHint: "Logging, consolidation and the session-start rules preload all read and write this shelf; when it is not default, each session is told to pass --shelf to its hypatia commands. Saving a change restarts the collector on the new shelf. Progress is kept per shelf, so switching back resumes where that shelf left off; on a new shelf, each session is logged from its start the next time it is active, and consolidated again (model calls). Choices come from hypatia list, read on demand when this page opens.",
			shelfLoading: "Reading hypatia list…",
			shelfLoadFailed: "Unable to load the shelf list.",
			shelfListingFailed: "hypatia list failed; the list may be stale: {message}",
			shelfDisconnected: "not connected",
			shelfOptionStatus: " ({status})",
			shelfNotListed: "not in hypatia list",
			shelfDisconnectedWarning: "Shelf {shelf} is registered but not connected; writes will fail.",
			shelfNotListedWarning: "hypatia has no shelf named {shelf}; writes will fail until you run hypatia connect <dir> --name {shelf}.",
			consolidationTitle: "Consolidation candidate models",
			modelSelectionHint: "Choose one or more models and set their priority. The list is read top-down: every consolidation starts on the first route, and each failed attempt degrades to the next one (how many fallbacks a task can reach is bounded by the queue's retry limit). Without a selection, conversations continue logging but consolidation stays idle.",
			modelCatalogLoading: "Loading available models…",
			modelCatalogFailed: "Unable to load available models.",
			modelCatalogPartial: "Some providers did not return a model catalog.",
			modelCatalogEmpty: "No models are currently available.",
			selectedModels: "Priority order (top first)",
			selectedModelsEmpty: "No model selected yet.",
			availableModels: "Available models",
			unavailableModels: "Unavailable or no longer advertised",
			modelUnavailable: "Unavailable",
			moveUp: "Move up",
			moveDown: "Move down",
			remove: "Remove",
			reasoningEffort: "Reasoning effort",
			reasoningFollowPurpose: "Follow the purpose policy",
			reasoningUnavailable: "This route declares no reasoning levels",
			reasoningStale: "no longer declared by this route",
			reasoningDefault: "Without one, this route defaults to: {effort}",
			reasoningBudgetHint: "Reasoning effort is how long the model may think. On \"follow the purpose policy\", summaries and adjudication ask for no reasoning where the route allows it — both are mechanical transforms, so thinking only spends the output budget — while the archive call keeps the model's own default. Choosing a level explicitly overrides that policy; any level other than off shares the output budget with the answer, so the plugin adds its thinking allowance, and a high level is still worth pairing with a larger output budget. Levels are declared by the model itself, and one it does not declare is dropped at call time with a warning.",
			retry: "Retry",
			checkEveryTurns: "Minimum turns between consolidations",
			minNewTokens: "Min new tokens",
			cascadeBatchSize: "Archive batch",
			dedupMaxDistance: "Relation distance",
			cascadeHint: "Every batch of same-tier summaries is archived into one entry a tier up. Relation distance is how near a new memory must be to an existing one to be worth judging a relationship.",
			limitsTitle: "Per-run consolidation size",
			limitsHint: "The input budget caps how much conversation is sent to the model (overflow keeps the most recent content); the output budget must fit the summary plus every work unit — too small and consolidation fails.",
			maxInputTokens: "Input budget (tokens)",
			maxOutputTokens: "Output budget (tokens)",
			maxWorkUnitsPerRun: "Max work units per run",
			recallPreload: "Recall: preload rules & taboos at session start",
			advancedHint: "Advanced fields (binaries, collector caps, queue tuning) can be edited in Settings → Plugins under this plugin, or under the {ns} entry's config in the profile patch.",
			reset: "Reset",
			save: "Save",
			saving: "Saving…",
			saveFailed: "Save failed: {message}",
			saveFailedShort: "Save failed",
			readOnly: "Read-only: settings document is not writable in this context.",
			unsaved: "Unsaved",
			viewMemory: "Memory",
			memoryTitle: "This session's memory",
			memoryUpdatedAt: "State updated {time}",
			memoryRefresh: "Refresh",
			memoryLoading: "Reading memory status…",
			memoryNoSnapshot: "The plugin has not published a status snapshot yet. Enable it, finish a turn, and come back.",
			memoryLoadFailed: "Unable to read memory status: {message}",
			memoryUnknown: "This session has no memory record yet. Logging starts once the first turn ends.",
			memoryLogged: "Conversation log",
			memorySeqValue: "event {seq}",
			memoryConsolidated: "Summarisation",
			memoryCaughtUp: "caught up",
			memoryBehind: "{behind} events behind the log",
			memorySummarize: "Summarise now",
			memorySummarizing: "Summarising…",
			memorySummarizeHint: "Consolidate the part of this conversation that has not been summarised yet, without waiting for the thresholds. Once caught up the button is disabled but stays in place, so it need not be rediscovered the next time the session falls behind.",
			memorySummarizeQueued: "Queued: events {from}–{to} will be summarised. The summary is written in the background on the plugin's own model route and costs this session no context.",
			memorySummarizeEmpty: "Nothing to summarise: the log is already consolidated.",
			memorySummarizeBusy: "A consolidation covering the same span is already queued.",
			memorySummarizeDisabled: "Consolidation is turned off in the settings.",
			memorySummarizeUnavailable: "Consolidation is unavailable: this composition mounted no model route for it.",
			memorySummarizeUnknown: "That session is no longer in memory, so it cannot be consolidated.",
			memorySummarizeUnknownReason: "Could not consolidate: {reason}",
			memorySummarizeFailed: "Could not start consolidation: {message}",
			memoryPending: "Waiting to summarise",
			memoryPendingValue: "~{tokens} tokens",
			memorySessionNode: "Session node",
			memorySessionNodeYes: "created",
			memorySessionNodeNo: "not created (the Host supplied no session summary)",
			memoryBelongTo: "Linked messages",
			memoryBelongToValue: "{count}",
			memoryDeferred: "Tasks waiting for the session to load",
			memoryFailedTitle: "Failed tasks",
			memoryFailedItem: "{kind} failed {attempts} times",
			memoryContentTitle: "Memory content",
			memoryContentFailed: "Unable to read memory content from the shelf: {message}",
			memorySummariesTitle: "Span summaries",
			memoryWorkUnitsTitle: "Work units",
			memoryNoSummaries: "This session has produced no summary yet. They appear here once consolidation runs.",
			memoryNoWorkUnits: "This session has yielded no work units yet.",
			memoryCount: "showing {shown} of {total}",
			memoryTier: "tier {level}",
			memoryWorkUnit: "work unit",
			memoryEntryExpand: "Expand",
			memoryEntryCollapse: "Collapse",
			memoryEntryEmpty: "This entry has no body, or it exceeded the display cap.",
			memoryCopyCode: "Copy",
			memoryCopiedCode: "Copied",
			memoryFootnotes: "Footnotes",
			memoryTruncated: "Content exceeded the display cap: earlier entries or over-long bodies were cut.",
			memoryChipOn: "Memory: on",
			memoryChipOff: "Memory: off",
			memoryChipOnAria: "Long-term memory is on for this session; click to turn it off",
			memoryChipOffAria: "Long-term memory is off for this session; click to turn it on",
			memoryChipTitle: "Session-level long-term memory switch: when off, this session injects no discipline, logs nothing and preloads no rules/taboos. Memories already written stay; manual hypatia CLI calls are not blocked.",
			memoryChipError: "Toggle failed",
			memoryHint: "Diagnostic view: raw msg-* conversation text is not shown here — ask the agent to retrieve it through hypatia. Status is re-read every 5 seconds; the timestamp is when the Host last saw that state change (the first read counts as one), so an unchanged one means nothing new happened. Both counts index the session log's event sequence (tool calls included, not messages), so their difference is what is left to summarise."
		};
		// src/client/SettingsCard.tsx
		/**
		* Configuration card for the `hypatia-auto-memory` namespace, rendered on
		* whichever seat the harness offers (see `plugin-card-seat.ts`).
		*
		* The card is a disclosure over the harness's own settings form: the header
		* folds it (collapsed by default where the page already names the plugin), and
		* the frame inside — read-only notice, controls, save, failure line — is
		* `SettingsForm` with the shared `Switch`, so only the fields this plugin
		* invents are drawn here. Edits are staged until Save, as the form expects.
		*/
		const DEFAULT_CONSOLIDATION = {
			models: [],
			maxInputTokens: 16e3,
			maxOutputTokens: 2e3,
			timeoutMs: 12e4,
			checkEveryTurns: 5,
			minNewTokens: 3e3,
			maxWorkUnitsPerRun: 3,
			adjudicate: true,
			dedupMaxDistance: .45,
			cascade: {
				enabled: true,
				batchSize: 16
			}
		};
		function getSnapshotValue(form) {
			return form.getSnapshot();
		}
		function subscribe(form, cb) {
			return form.subscribe(cb);
		}
		function sectionValue(snap) {
			return snap.value ?? snap.base ?? void 0;
		}
		function useScopeValue(form) {
			const [snap, setSnap] = (0, react.useState)(() => getSnapshotValue(form));
			(0, react.useEffect)(() => {
				setSnap(getSnapshotValue(form));
				return subscribe(form, () => setSnap(getSnapshotValue(form)));
			}, [form]);
			return {
				snap,
				value: (0, react.useMemo)(() => sectionValue(snap), [snap])
			};
		}
		function same(a, b) {
			return JSON.stringify(a) === JSON.stringify(b);
		}
		function SettingsCard({ scope, loadModelCatalog, loadShelfInventory, t }) {
			const bodyId = (0, react.useId)();
			const [open, setOpen] = (0, react.useState)(false);
			const { snap, value } = useScopeValue(scope);
			const disabled = !snap.writable;
			const base = (0, react.useMemo)(() => snap.base ?? {}, [snap.base]);
			const resolved = (0, react.useMemo)(() => value ?? base ?? {
				enabled: true,
				autoApprove: true,
				shelf: "default",
				consolidation: DEFAULT_CONSOLIDATION,
				recall: { preloadRulesTaboos: true }
			}, [value, base]);
			const [draft, setDraft] = (0, react.useState)(resolved);
			const [saving, setSaving] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const [catalogStatus, setCatalogStatus] = (0, react.useState)("idle");
			const [catalogGroups, setCatalogGroups] = (0, react.useState)([]);
			const [catalogPartial, setCatalogPartial] = (0, react.useState)(false);
			const catalogGeneration = (0, react.useRef)(0);
			const [shelfStatus, setShelfStatus] = (0, react.useState)("idle");
			const [shelves, setShelves] = (0, react.useState)([]);
			const [shelfListingError, setShelfListingError] = (0, react.useState)("");
			const shelfGeneration = (0, react.useRef)(0);
			(0, react.useEffect)(() => {
				setDraft(resolved);
			}, [resolved]);
			const dirty = (0, react.useMemo)(() => !same(draft, resolved), [draft, resolved]);
			const consolidation = draft.consolidation ?? DEFAULT_CONSOLIDATION;
			const recall = draft.recall ?? { preloadRulesTaboos: true };
			const saveBlocked = disabled || !dirty || saving;
			const updateConsolidation = (0, react.useCallback)((patch) => {
				setDraft((prev) => ({
					...prev,
					consolidation: {
						...prev.consolidation ?? DEFAULT_CONSOLIDATION,
						...patch
					}
				}));
			}, []);
			const loadCatalog = (0, react.useCallback)(async () => {
				const generation = ++catalogGeneration.current;
				setCatalogStatus("loading");
				setCatalogPartial(false);
				try {
					const catalog = await loadModelCatalog();
					if (generation !== catalogGeneration.current) return;
					setCatalogGroups(catalog.groups);
					setCatalogPartial(catalog.partial);
					setCatalogStatus("ready");
				} catch {
					if (generation !== catalogGeneration.current) return;
					setCatalogStatus("error");
				}
			}, [loadModelCatalog]);
			(0, react.useEffect)(() => {
				loadCatalog();
				return () => {
					catalogGeneration.current += 1;
				};
			}, [loadCatalog]);
			const loadShelves = (0, react.useCallback)(async () => {
				const generation = ++shelfGeneration.current;
				setShelfStatus("loading");
				try {
					const inventory = await loadShelfInventory();
					if (generation !== shelfGeneration.current) return;
					setShelves(inventory.shelves);
					setShelfListingError(inventory.error);
					setShelfStatus("ready");
				} catch {
					if (generation !== shelfGeneration.current) return;
					setShelfStatus("error");
				}
			}, [loadShelfInventory]);
			(0, react.useEffect)(() => {
				loadShelves();
				return () => {
					shelfGeneration.current += 1;
				};
			}, [loadShelves]);
			const draftShelf = draft.shelf ?? "default";
			const baseShelf = base.shelf ?? "default";
			const choices = (0, react.useMemo)(() => shelfChoices(shelves, [
				draftShelf,
				resolved.shelf ?? "default",
				baseShelf
			]), [
				shelves,
				draftShelf,
				resolved.shelf,
				baseShelf
			]);
			const chosen = choices.find((choice) => choice.name === draftShelf);
			const candidates = (0, react.useMemo)(() => {
				const models = consolidation.models ?? [];
				return consolidationModelCandidates(catalogGroups, models, new Set(models.map(consolidationModelKey)));
			}, [catalogGroups, consolidation.models]);
			const selectedModels = (0, react.useMemo)(() => orderedConsolidationModels(consolidation.models ?? [], candidates), [consolidation.models, candidates]);
			const toggleModel = (0, react.useCallback)((candidate) => {
				if (disabled || saving) return;
				setDraft((current) => {
					const currentConsolidation = current.consolidation ?? DEFAULT_CONSOLIDATION;
					const currentModels = currentConsolidation.models ?? [];
					const key = consolidationModelKey(candidate);
					const models = currentModels.some((route) => consolidationModelKey(route) === key) ? currentModels.filter((route) => consolidationModelKey(route) !== key) : [...currentModels, {
						provider: candidate.provider,
						model: candidate.model
					}];
					return {
						...current,
						consolidation: {
							...currentConsolidation,
							models
						}
					};
				});
			}, [disabled, saving]);
			/**
			* Reorder one entry of the priority list. A no-op move leaves the draft
			* untouched (the mover returns the original array), so the "unsaved" badge
			* does not light up for a click that changed nothing.
			*/
			const moveModel = (0, react.useCallback)((from, to) => {
				if (disabled || saving) return;
				setDraft((current) => {
					const currentConsolidation = current.consolidation ?? DEFAULT_CONSOLIDATION;
					const currentModels = currentConsolidation.models ?? [];
					const models = moveConsolidationModel(currentModels, from, to);
					if (models === currentModels) return current;
					return {
						...current,
						consolidation: {
							...currentConsolidation,
							models
						}
					};
				});
			}, [disabled, saving]);
			/**
			* Set or clear one route's thinking level. Clearing REMOVES the key rather
			* than storing `undefined`, so the saved patch carries only what the user
			* chose and nothing reading the profile can confuse "not configured" with
			* "configured as nothing".
			*/
			const setModelEffort = (0, react.useCallback)((index, effort) => {
				if (disabled || saving) return;
				setDraft((current) => {
					const currentConsolidation = current.consolidation ?? DEFAULT_CONSOLIDATION;
					const currentModels = currentConsolidation.models ?? [];
					if (index < 0 || index >= currentModels.length) return current;
					const models = currentModels.map((route, at) => {
						if (at !== index) return route;
						if (effort === void 0) {
							const cleared = { ...route };
							delete cleared.reasoningEffort;
							return cleared;
						}
						return {
							...route,
							reasoningEffort: effort
						};
					});
					return {
						...current,
						consolidation: {
							...currentConsolidation,
							models
						}
					};
				});
			}, [disabled, saving]);
			/** Display label for one thinking-level option, in the card's own words. */
			const effortChoiceLabel = (0, react.useCallback)((choice) => {
				if (choice.effort === void 0) return t("reasoningFollowPurpose");
				const name = choice.name ?? choice.effort;
				return choice.stale === true ? `${name} · ${t("reasoningStale")}` : name;
			}, [t]);
			/**
			* What the adapter does when no effort is sent. Only a hint: this plugin
			* cannot pin it, because omitting the field is what lets its own per-purpose
			* policy apply.
			*/
			const routeDefaultLabel = (0, react.useCallback)((candidate) => {
				const reasoning = candidate.reasoning;
				const fallback = reasoning?.defaultEffort;
				if (reasoning === void 0 || fallback === void 0) return void 0;
				return t("reasoningDefault", { effort: reasoning.efforts.find((effort) => effort.id === fallback)?.name ?? fallback });
			}, [t]);
			const discard = (0, react.useCallback)(() => {
				setDraft(resolved);
				setError(null);
			}, [resolved]);
			const save = (0, react.useCallback)(async () => {
				if (saveBlocked) return;
				setSaving(true);
				setError(null);
				try {
					const ops = [];
					const setField = (field, value) => {
						ops.push({
							op: "set",
							path: [field],
							value
						});
					};
					if (!same(draft.enabled, resolved.enabled)) setField("enabled", draft.enabled);
					if (!same(draft.autoApprove, resolved.autoApprove)) setField("autoApprove", draft.autoApprove);
					if (!same(draft.shelf, resolved.shelf)) setField("shelf", draft.shelf);
					if (!same(draft.consolidation, resolved.consolidation)) setField("consolidation", draft.consolidation);
					if (!same(draft.recall, resolved.recall)) setField("recall", draft.recall);
					if (ops.length > 0 && !await scope.mutate(ops)) throw new Error("the Host refused the change; nothing was saved");
				} catch (err) {
					const message = err instanceof Error ? err.message : String(err);
					console.error(`[${NS}] save failed:`, err);
					setError(message);
				} finally {
					setSaving(false);
				}
			}, [
				draft,
				resolved,
				saveBlocked,
				scope
			]);
			if (snap.status === "loading") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				className: SettingsCard_module_css_default.status,
				children: t("loading", { ns: NS })
			});
			if (snap.status === "unavailable") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				className: SettingsCard_module_css_default.status,
				children: t("unavailable", { ns: NS })
			});
			const availableGroups = /* @__PURE__ */ new Map();
			const unavailable = [];
			for (const candidate of candidates) {
				if (!candidate.available) {
					unavailable.push(candidate);
					continue;
				}
				const group = availableGroups.get(candidate.provider);
				if (group === void 0) availableGroups.set(candidate.provider, {
					providerName: candidate.providerName,
					candidates: [candidate]
				});
				else group.candidates.push(candidate);
			}
			const renderCandidate = (candidate) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
				className: SettingsCard_module_css_default.model,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						type: "checkbox",
						checked: candidate.selected,
						disabled: disabled || saving,
						onChange: () => toggleModel(candidate)
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: SettingsCard_module_css_default.modelName,
						children: candidate.modelName
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: SettingsCard_module_css_default.route,
						children: `${candidate.providerName} · ${candidate.provider}/${candidate.model}`
					})] }),
					!candidate.available ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: SettingsCard_module_css_default.unavailable,
						children: t("modelUnavailable")
					}) : null
				]
			}, candidate.key);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: SettingsCard_module_css_default.card,
				"aria-label": t("title"),
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: SettingsCard_module_css_default.header,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
						type: "button",
						className: SettingsCard_module_css_default.toggle,
						"aria-expanded": open,
						"aria-controls": bodyId,
						onClick: () => {
							setOpen((value) => !value);
						},
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronDownOutlineRegular, {
							className: SettingsCard_module_css_default.chevron,
							size: 12,
							"aria-hidden": "true"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: SettingsCard_module_css_default.sectionName,
							children: t("configSection")
						})]
					}), error !== null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: SettingsCard_module_css_default.failedPill,
						children: t("saveFailedShort")
					}) : dirty ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: SettingsCard_module_css_default.pending,
						children: t("unsaved")
					}) : null]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: SettingsCard_module_css_default.body,
					id: bodyId,
					hidden: !open,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.SettingsForm, {
						labels: {
							unavailable: t("unavailable", { ns: NS }),
							readOnly: t("readOnly"),
							saveFailed: t("saveFailed", { message: error ?? "" }),
							save: t("save"),
							saving: t("saving")
						},
						state: {
							available: true,
							writable: snap.writable,
							dirty,
							invalid: false,
							saving,
							failed: error !== null
						},
						onSave: () => {
							save();
						},
						onDiscard: discard,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: SettingsCard_module_css_default.field,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: SettingsCard_module_css_default.fieldHead,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: SettingsCard_module_css_default.label,
										children: t("enable")
									}), draft.enabled !== (base.enabled ?? true) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: SettingsCard_module_css_default.reset,
										disabled,
										onClick: () => setDraft((current) => ({
											...current,
											enabled: base.enabled ?? true
										})),
										children: t("reset")
									}) : null]
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Switch, {
									checked: draft.enabled ?? true,
									label: t("enable"),
									disabled,
									onChange: (enabled) => setDraft((current) => ({
										...current,
										enabled
									}))
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: SettingsCard_module_css_default.field,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: SettingsCard_module_css_default.fieldHead,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: SettingsCard_module_css_default.label,
											children: t("autoApprove")
										}), (draft.autoApprove ?? true) !== (base.autoApprove ?? true) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: SettingsCard_module_css_default.reset,
											disabled,
											onClick: () => setDraft((current) => ({
												...current,
												autoApprove: base.autoApprove ?? true
											})),
											children: t("reset")
										}) : null]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Switch, {
										checked: draft.autoApprove ?? true,
										label: t("autoApprove"),
										disabled,
										onChange: (autoApprove) => setDraft((current) => ({
											...current,
											autoApprove
										}))
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: SettingsCard_module_css_default.hint,
										children: t("autoApproveHint")
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: SettingsCard_module_css_default.field,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: SettingsCard_module_css_default.fieldHead,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
											className: SettingsCard_module_css_default.label,
											htmlFor: "ham-shelf",
											children: t("shelf")
										}), draftShelf !== baseShelf ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: SettingsCard_module_css_default.reset,
											disabled,
											onClick: () => setDraft((current) => ({
												...current,
												shelf: baseShelf
											})),
											children: t("reset")
										}) : null]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("select", {
										id: "ham-shelf",
										className: SettingsCard_module_css_default.select,
										value: draftShelf,
										disabled: disabled || saving,
										onChange: (event) => {
											const shelf = event.target.value;
											setDraft((current) => ({
												...current,
												shelf
											}));
										},
										children: choices.map((choice) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("option", {
											value: choice.name,
											children: [
												choice.name,
												choice.path !== "" ? ` — ${choice.path}` : "",
												!choice.listed ? t("shelfOptionStatus", { status: t("shelfNotListed") }) : !choice.connected ? t("shelfOptionStatus", { status: t("shelfDisconnected") }) : ""
											]
										}, choice.name))
									}),
									shelfStatus === "loading" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: SettingsCard_module_css_default.notice,
										role: "status",
										children: t("shelfLoading")
									}) : null,
									shelfStatus === "error" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: SettingsCard_module_css_default.catalogError,
										role: "alert",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("shelfLoadFailed") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											disabled: saving,
											onClick: () => {
												loadShelves();
											},
											children: t("retry")
										})]
									}) : null,
									shelfStatus === "ready" && shelfListingError !== "" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: SettingsCard_module_css_default.notice,
										role: "status",
										children: t("shelfListingFailed", { message: shelfListingError })
									}) : null,
									shelfStatus === "ready" && shelfListingError === "" && chosen !== void 0 && (!chosen.listed || !chosen.connected) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: SettingsCard_module_css_default.warning,
										role: "status",
										children: t(chosen.listed ? "shelfDisconnectedWarning" : "shelfNotListedWarning", { shelf: chosen.name })
									}) : null,
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: SettingsCard_module_css_default.hint,
										children: t("shelfHint")
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
								className: SettingsCard_module_css_default.group,
								"aria-labelledby": "ham-consolidation-title",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
										id: "ham-consolidation-title",
										className: SettingsCard_module_css_default.groupTitle,
										children: t("consolidationTitle")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: SettingsCard_module_css_default.hint,
										children: t("modelSelectionHint")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: SettingsCard_module_css_default.modelSelection,
										children: [
											catalogStatus === "loading" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
												className: SettingsCard_module_css_default.notice,
												role: "status",
												children: t("modelCatalogLoading")
											}) : null,
											catalogStatus === "error" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: SettingsCard_module_css_default.catalogError,
												role: "alert",
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("modelCatalogFailed") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
													type: "button",
													disabled: saving,
													onClick: () => {
														loadCatalog();
													},
													children: t("retry")
												})]
											}) : null,
											catalogPartial ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
												className: SettingsCard_module_css_default.notice,
												children: t("modelCatalogPartial")
											}) : null,
											candidates.length > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("fieldset", {
												className: SettingsCard_module_css_default.models,
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("legend", { children: t("selectedModels") }), selectedModels.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
													className: SettingsCard_module_css_default.notice,
													children: t("selectedModelsEmpty")
												}) : selectedModels.map((candidate, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: SettingsCard_module_css_default.selectedRow,
													children: [
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: SettingsCard_module_css_default.order,
															children: index + 1
														}),
														/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
															className: SettingsCard_module_css_default.selectedText,
															children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																className: SettingsCard_module_css_default.modelName,
																children: candidate.modelName
															}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																className: SettingsCard_module_css_default.route,
																children: `${candidate.providerName} · ${candidate.provider}/${candidate.model}`
															})]
														}),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("select", {
															className: SettingsCard_module_css_default.effort,
															"aria-label": `${t("reasoningEffort")}: ${candidate.modelName}`,
															title: candidate.reasoning === void 0 ? t("reasoningUnavailable") : routeDefaultLabel(candidate) ?? t("reasoningFollowPurpose"),
															value: candidate.reasoningEffort ?? "",
															disabled: disabled || saving || candidate.reasoning === void 0,
															onChange: (event) => setModelEffort(index, event.target.value === "" ? void 0 : event.target.value),
															children: reasoningEffortChoices(candidate.reasoning, candidate.reasoningEffort).map((choice) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
																value: choice.effort ?? "",
																children: effortChoiceLabel(choice)
															}, choice.key))
														}),
														!candidate.available ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: SettingsCard_module_css_default.unavailable,
															children: t("modelUnavailable")
														}) : null,
														/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
															className: SettingsCard_module_css_default.rowActions,
															children: [
																/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
																	type: "button",
																	className: SettingsCard_module_css_default.move,
																	title: t("moveUp"),
																	"aria-label": `${t("moveUp")}: ${candidate.modelName}`,
																	disabled: disabled || saving || index === 0,
																	onClick: () => moveModel(index, index - 1),
																	children: "↑"
																}),
																/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
																	type: "button",
																	className: SettingsCard_module_css_default.move,
																	title: t("moveDown"),
																	"aria-label": `${t("moveDown")}: ${candidate.modelName}`,
																	disabled: disabled || saving || index === selectedModels.length - 1,
																	onClick: () => moveModel(index, index + 1),
																	children: "↓"
																}),
																/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
																	type: "button",
																	className: SettingsCard_module_css_default.move,
																	title: t("remove"),
																	"aria-label": `${t("remove")}: ${candidate.modelName}`,
																	disabled: disabled || saving,
																	onClick: () => toggleModel(candidate),
																	children: "×"
																})
															]
														})
													]
												}, candidate.key))]
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("fieldset", {
												className: SettingsCard_module_css_default.models,
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("legend", { children: t("availableModels") }),
													[...availableGroups].map(([provider, group]) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
														className: SettingsCard_module_css_default.modelGroup,
														children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
															className: SettingsCard_module_css_default.providerName,
															children: group.providerName
														}), group.candidates.map(renderCandidate)]
													}, provider)),
													unavailable.length > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
														className: SettingsCard_module_css_default.modelGroup,
														children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
															className: SettingsCard_module_css_default.providerName,
															children: t("unavailableModels")
														}), unavailable.map(renderCandidate)]
													}) : null
												]
											})] }) : catalogStatus === "ready" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
												className: SettingsCard_module_css_default.notice,
												children: t("modelCatalogEmpty")
											}) : null,
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
												className: SettingsCard_module_css_default.hint,
												children: t("reasoningBudgetHint")
											})
										]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: SettingsCard_module_css_default.pairedFields,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: SettingsCard_module_css_default.field,
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: SettingsCard_module_css_default.fieldHead,
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
													className: SettingsCard_module_css_default.label,
													htmlFor: "ham-checkEveryTurns",
													children: t("checkEveryTurns")
												}), consolidation.checkEveryTurns !== (base.consolidation?.checkEveryTurns ?? DEFAULT_CONSOLIDATION.checkEveryTurns) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
													type: "button",
													className: SettingsCard_module_css_default.reset,
													disabled,
													onClick: () => updateConsolidation({ checkEveryTurns: base.consolidation?.checkEveryTurns ?? DEFAULT_CONSOLIDATION.checkEveryTurns }),
													children: t("reset")
												}) : null]
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
												id: "ham-checkEveryTurns",
												className: SettingsCard_module_css_default.input,
												type: "number",
												min: 1,
												value: consolidation.checkEveryTurns,
												disabled,
												onChange: (event) => updateConsolidation({ checkEveryTurns: Number(event.target.value) })
											})]
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: SettingsCard_module_css_default.field,
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: SettingsCard_module_css_default.fieldHead,
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
													className: SettingsCard_module_css_default.label,
													htmlFor: "ham-minNewTokens",
													children: t("minNewTokens")
												}), consolidation.minNewTokens !== (base.consolidation?.minNewTokens ?? DEFAULT_CONSOLIDATION.minNewTokens) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
													type: "button",
													className: SettingsCard_module_css_default.reset,
													disabled,
													onClick: () => updateConsolidation({ minNewTokens: base.consolidation?.minNewTokens ?? DEFAULT_CONSOLIDATION.minNewTokens }),
													children: t("reset")
												}) : null]
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
												id: "ham-minNewTokens",
												className: SettingsCard_module_css_default.input,
												type: "number",
												min: 0,
												value: consolidation.minNewTokens,
												disabled,
												onChange: (event) => updateConsolidation({ minNewTokens: Number(event.target.value) })
											})]
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: SettingsCard_module_css_default.pairedFields,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: SettingsCard_module_css_default.field,
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: SettingsCard_module_css_default.fieldHead,
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
													className: SettingsCard_module_css_default.label,
													htmlFor: "ham-cascadeBatchSize",
													children: t("cascadeBatchSize")
												}), (consolidation.cascade?.batchSize ?? DEFAULT_CONSOLIDATION.cascade.batchSize) !== (base.consolidation?.cascade?.batchSize ?? DEFAULT_CONSOLIDATION.cascade.batchSize) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
													type: "button",
													className: SettingsCard_module_css_default.reset,
													disabled,
													onClick: () => updateConsolidation({ cascade: {
														...consolidation.cascade ?? DEFAULT_CONSOLIDATION.cascade,
														batchSize: base.consolidation?.cascade?.batchSize ?? DEFAULT_CONSOLIDATION.cascade.batchSize
													} }),
													children: t("reset")
												}) : null]
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
												id: "ham-cascadeBatchSize",
												className: SettingsCard_module_css_default.input,
												type: "number",
												min: 2,
												value: consolidation.cascade?.batchSize ?? DEFAULT_CONSOLIDATION.cascade.batchSize,
												disabled,
												onChange: (event) => updateConsolidation({ cascade: {
													...consolidation.cascade ?? DEFAULT_CONSOLIDATION.cascade,
													batchSize: Number(event.target.value)
												} })
											})]
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: SettingsCard_module_css_default.field,
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: SettingsCard_module_css_default.fieldHead,
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
													className: SettingsCard_module_css_default.label,
													htmlFor: "ham-dedupMaxDistance",
													children: t("dedupMaxDistance")
												}), (consolidation.dedupMaxDistance ?? DEFAULT_CONSOLIDATION.dedupMaxDistance) !== (base.consolidation?.dedupMaxDistance ?? DEFAULT_CONSOLIDATION.dedupMaxDistance) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
													type: "button",
													className: SettingsCard_module_css_default.reset,
													disabled,
													onClick: () => updateConsolidation({ dedupMaxDistance: base.consolidation?.dedupMaxDistance ?? DEFAULT_CONSOLIDATION.dedupMaxDistance }),
													children: t("reset")
												}) : null]
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
												id: "ham-dedupMaxDistance",
												className: SettingsCard_module_css_default.input,
												type: "number",
												min: 0,
												step: .05,
												value: consolidation.dedupMaxDistance ?? DEFAULT_CONSOLIDATION.dedupMaxDistance,
												disabled,
												onChange: (event) => updateConsolidation({ dedupMaxDistance: Number(event.target.value) })
											})]
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: SettingsCard_module_css_default.hint,
										children: t("cascadeHint")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
										className: SettingsCard_module_css_default.limitsTitle,
										children: t("limitsTitle")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: SettingsCard_module_css_default.hint,
										children: t("limitsHint")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: SettingsCard_module_css_default.pairedFields,
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: SettingsCard_module_css_default.field,
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: SettingsCard_module_css_default.fieldHead,
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
														className: SettingsCard_module_css_default.label,
														htmlFor: "ham-maxInputTokens",
														children: t("maxInputTokens")
													}), consolidation.maxInputTokens !== (base.consolidation?.maxInputTokens ?? DEFAULT_CONSOLIDATION.maxInputTokens) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														className: SettingsCard_module_css_default.reset,
														disabled,
														onClick: () => updateConsolidation({ maxInputTokens: base.consolidation?.maxInputTokens ?? DEFAULT_CONSOLIDATION.maxInputTokens }),
														children: t("reset")
													}) : null]
												}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
													id: "ham-maxInputTokens",
													className: SettingsCard_module_css_default.input,
													type: "number",
													min: 1e3,
													step: 1e3,
													value: consolidation.maxInputTokens,
													disabled,
													onChange: (event) => updateConsolidation({ maxInputTokens: Number(event.target.value) })
												})]
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: SettingsCard_module_css_default.field,
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: SettingsCard_module_css_default.fieldHead,
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
														className: SettingsCard_module_css_default.label,
														htmlFor: "ham-maxOutputTokens",
														children: t("maxOutputTokens")
													}), consolidation.maxOutputTokens !== (base.consolidation?.maxOutputTokens ?? DEFAULT_CONSOLIDATION.maxOutputTokens) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														className: SettingsCard_module_css_default.reset,
														disabled,
														onClick: () => updateConsolidation({ maxOutputTokens: base.consolidation?.maxOutputTokens ?? DEFAULT_CONSOLIDATION.maxOutputTokens }),
														children: t("reset")
													}) : null]
												}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
													id: "ham-maxOutputTokens",
													className: SettingsCard_module_css_default.input,
													type: "number",
													min: 200,
													step: 200,
													value: consolidation.maxOutputTokens,
													disabled,
													onChange: (event) => updateConsolidation({ maxOutputTokens: Number(event.target.value) })
												})]
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: SettingsCard_module_css_default.field,
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: SettingsCard_module_css_default.fieldHead,
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("label", {
														className: SettingsCard_module_css_default.label,
														htmlFor: "ham-maxWorkUnitsPerRun",
														children: t("maxWorkUnitsPerRun")
													}), consolidation.maxWorkUnitsPerRun !== (base.consolidation?.maxWorkUnitsPerRun ?? DEFAULT_CONSOLIDATION.maxWorkUnitsPerRun) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
														type: "button",
														className: SettingsCard_module_css_default.reset,
														disabled,
														onClick: () => updateConsolidation({ maxWorkUnitsPerRun: base.consolidation?.maxWorkUnitsPerRun ?? DEFAULT_CONSOLIDATION.maxWorkUnitsPerRun }),
														children: t("reset")
													}) : null]
												}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Input, {
													id: "ham-maxWorkUnitsPerRun",
													className: SettingsCard_module_css_default.input,
													type: "number",
													min: 1,
													max: 10,
													value: consolidation.maxWorkUnitsPerRun,
													disabled,
													onChange: (event) => updateConsolidation({ maxWorkUnitsPerRun: Number(event.target.value) })
												})]
											})
										]
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: SettingsCard_module_css_default.field,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: SettingsCard_module_css_default.fieldHead,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: SettingsCard_module_css_default.label,
										children: t("recallPreload")
									}), (recall.preloadRulesTaboos ?? true) !== (base.recall?.preloadRulesTaboos ?? true) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: SettingsCard_module_css_default.reset,
										disabled,
										onClick: () => setDraft((current) => ({
											...current,
											recall: {
												...current.recall ?? { preloadRulesTaboos: true },
												preloadRulesTaboos: base.recall?.preloadRulesTaboos ?? true
											}
										})),
										children: t("reset")
									}) : null]
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Switch, {
									checked: recall.preloadRulesTaboos ?? true,
									label: t("recallPreload"),
									disabled,
									onChange: (preloadRulesTaboos) => setDraft((current) => ({
										...current,
										recall: {
											...current.recall ?? { preloadRulesTaboos: true },
											preloadRulesTaboos
										}
									}))
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: SettingsCard_module_css_default.advancedHint,
								children: t("advancedHint", { ns: NS })
							})
						]
					})
				})]
			});
		}
		// src/client/model-catalog-remote.ts
		/**
		* Load the Host model directory through the `models` Remote.
		*
		* @param remotes - The namespaces available to this client, as services.
		* @returns The catalog projection the settings card consumes.
		* @throws Error when the Host exposes no `models.catalog`, or the Host reports
		*   a failure — either way the card shows its error state with the reason.
		*/
		async function loadModelDirectory(remotes) {
			const models = remotes.models;
			const catalog = models?.catalog;
			if (typeof catalog !== "function") throw new Error("model catalog: this Host exposes no models.catalog (it may have no LLM configured)");
			return readCatalogResponse(await catalog.call(models));
		}
		/**
		* Fold one Remote response into the catalog projection.
		*
		* The envelope is what can go wrong when the resolved namespace is not the one
		* expected — an `ok: true` without `groups` is a different `catalog()` method,
		* not an empty directory, and saying so beats rendering an empty picker.
		*/
		function readCatalogResponse(response) {
			const result = response;
			if (result?.ok !== true) {
				const code = typeof result?.error?.code === "string" ? result.error.code : "model-catalog/failed";
				const message = typeof result?.error?.message === "string" ? result.error.message : "the Host returned no model catalog";
				throw new Error(`${code}: ${message}`);
			}
			const groups = result.value?.groups;
			if (!Array.isArray(groups)) throw new Error("model catalog: the Host returned no provider groups");
			return {
				groups: groups.filter(isProviderGroup),
				partial: Array.isArray(result.value?.failures) && result.value.failures.length > 0
			};
		}
		/**
		* Whether one entry is a provider group the projections can read.
		*
		* Deliberately shallow: the model entries are display data that the card
		* tolerates, while a group without an id or a models array would produce
		* candidates keyed on `undefined`.
		*/
		function isProviderGroup(value) {
			if (typeof value !== "object" || value === null) return false;
			const group = value;
			return typeof group.id === "string" && typeof group.name === "string" && Array.isArray(group.models);
		}
		// src/client/memory-client.ts
		/** Route prefix the Host claims; the tab appends `/session`. */
		const MEMORY_API_PREFIX = "/api/dsh-hypatia-auto-memory";
		/**
		* Why an explicit consolidation request queued nothing, matching the Host's
		* `SUMMARIZE_REASON` vocabulary (src/consolidator.js). Kept as named constants
		* so the view's switch and the Host's answers cannot drift apart on a typo.
		*/
		const SUMMARIZE_REASON = {
			disabled: "disabled",
			empty: "empty",
			busy: "busy",
			unknownSession: "unknown-session",
			unavailable: "unavailable"
		};
		/** Whether "summarise now" has work to do for this session. */
		function canSummarize(session) {
			return session.known && !session.caughtUp;
		}
		/**
		* The URL one refresh reads.
		* @param sessionId - the session the tab is bound to.
		* @param content - whether to ask the Host to read the shelf as well.
		* @returns a same-origin path with its query.
		*/
		function memoryUrl(sessionId, content) {
			const query = new URLSearchParams({ session: sessionId });
			if (content) query.set("content", "1");
			return `${MEMORY_API_PREFIX}/session?${query.toString()}`;
		}
		/** Fetch one session's memory from the Host. */
		const fetchMemory = async (sessionId, { content }) => {
			const response = await fetch(memoryUrl(sessionId, content), {
				method: "GET",
				credentials: "same-origin",
				headers: { accept: "application/json" }
			});
			const body = await response.json().catch(() => void 0);
			if (!response.ok) {
				const message = isRecord(body) && typeof body.error === "string" ? body.error : `HTTP ${String(response.status)}`;
				throw new Error(message);
			}
			const payload = parseMemoryPayload(body, sessionId);
			if (payload === void 0) throw new Error("the Host returned an unreadable memory payload");
			return payload;
		};
		/**
		* The URL one explicit consolidation request POSTs to.
		* @param sessionId - the session to consolidate.
		* @returns a same-origin path with its query.
		*/
		function summarizeUrl(sessionId) {
			const query = new URLSearchParams({ session: sessionId });
			return `${MEMORY_API_PREFIX}/consolidate?${query.toString()}`;
		}
		/**
		* Ask the Host to consolidate one session now.
		*
		* `POST`, never `GET`: a write must not be reachable from a link or an image
		* tag. The Host keeps the same self-authentication on this route as on the read
		* ones (loopback socket, loopback `Host`, same-origin), and the body is empty —
		* everything the request means is in the URL.
		*/
		const summarizeMemory = async (sessionId) => {
			const response = await fetch(summarizeUrl(sessionId), {
				method: "POST",
				credentials: "same-origin",
				headers: { accept: "application/json" }
			});
			const body = await response.json().catch(() => void 0);
			if (!response.ok) {
				const message = isRecord(body) && typeof body.error === "string" ? body.error : `HTTP ${String(response.status)}`;
				throw new Error(message);
			}
			const result = parseSummarizeResult(body, sessionId);
			if (result === void 0) throw new Error("the Host returned an unreadable consolidation answer");
			return result;
		};
		/**
		* Read the Host's consolidation answer, defensively.
		*
		* A body without a boolean `queued` is unreadable rather than "not queued": the
		* whole point of the answer is to distinguish "accepted" from "nothing to do",
		* and guessing would put a wrong sentence in front of the user.
		*
		* @param value - the parsed response body.
		* @param sessionId - the session that was asked for.
		* @returns the result, or undefined when the body is not one.
		*/
		function parseSummarizeResult(value, sessionId) {
			if (!isRecord(value) || typeof value.queued !== "boolean") return void 0;
			return {
				sessionId: str(value.sessionId) || sessionId,
				queued: value.queued,
				reason: str(value.reason),
				fromSeq: num(value.fromSeq),
				toSeq: num(value.toSeq)
			};
		}
		/**
		* Fetch the shelf listing for the settings card.
		*
		* Rides the same self-authenticating route family as the Memory tab — the
		* settings page passes the same loopback / same-origin checks — because the
		* 0.1.7 settings domain no longer lets a Host plugin publish a dynamic,
		* non-config namespace for the card to read.
		*/
		const fetchShelves = async () => {
			const response = await fetch(`${MEMORY_API_PREFIX}/shelves`, {
				method: "GET",
				credentials: "same-origin",
				headers: { accept: "application/json" }
			});
			const body = await response.json().catch(() => void 0);
			if (!response.ok) {
				const message = isRecord(body) && typeof body.error === "string" ? body.error : `HTTP ${String(response.status)}`;
				throw new Error(message);
			}
			const inventory = parseShelfInventory(body);
			if (inventory === void 0) throw new Error("the Host returned an unreadable shelf listing");
			return inventory;
		};
		/**
		* Read the Host's `/shelves` answer into the card's shape, defensively.
		* @param value - the parsed response body.
		* @returns the listing, or undefined when the body is not one.
		*/
		function parseShelfInventory(value) {
			if (!isRecord(value)) return void 0;
			return {
				shelves: Array.isArray(value.shelves) ? value.shelves.flatMap((shelf) => {
					if (!isRecord(shelf) || typeof shelf.name !== "string" || shelf.name === "") return [];
					return [{
						name: shelf.name,
						path: typeof shelf.path === "string" ? shelf.path : "",
						connected: shelf.connected === true
					}];
				}) : [],
				error: str(value.error)
			};
		}
		/**
		* Session-log events that are recorded but not yet consolidated.
		*
		* Both watermarks index the same log, so their difference is exactly the work
		* consolidation still owes. Clamped at zero: a consolidation run may cover a
		* range the logging watermark has not caught up to yet, which is not a backlog.
		*
		* @param session - the session half of a payload.
		* @returns the gap in session-log events.
		*/
		function consolidationGap(session) {
			return Math.max(0, session.loggedSeq - session.consolidatedSeq);
		}
		function isRecord(value) {
			return typeof value === "object" && value !== null && !Array.isArray(value);
		}
		function num(value) {
			return typeof value === "number" && Number.isFinite(value) ? value : 0;
		}
		function str(value) {
			return typeof value === "string" ? value : "";
		}
		function parseFailedTasks(value) {
			if (!Array.isArray(value)) return [];
			return value.flatMap((entry) => isRecord(entry) ? [{
				kind: str(entry.kind),
				sessionId: str(entry.sessionId),
				attempts: num(entry.attempts),
				error: str(entry.error)
			}] : []);
		}
		function parseEntries(value) {
			if (!Array.isArray(value)) return [];
			return value.flatMap((entry) => {
				if (!isRecord(entry)) return [];
				const name = str(entry.name);
				if (name === "") return [];
				return [{
					name,
					markdown: str(entry.markdown),
					level: num(entry.level) || 1,
					createdAt: str(entry.createdAt)
				}];
			});
		}
		/**
		* Read the Host's answer into the tab's shape, defensively.
		*
		* A malformed field falls back to its zero value rather than reaching the DOM;
		* a payload with no usable `session` is rejected outright, because rendering a
		* panel of zeros for a session the Host never answered about would be a lie.
		*
		* A status-only answer parses to `content: undefined` — never to empty lists,
		* which is what made the five-second poll erase the shelf content. The Host also
		* states which half it sent (`content`), and that flag is what this prefers; the
		* key sniffing beside it keeps a bundle built after the flag from misreading a
		* Host that predates it, so the fix does not need a profile restart to land.
		*
		* @param value - the parsed response body.
		* @param sessionId - the session that was asked for.
		* @returns the payload, or undefined when the body is not one.
		*/
		function parseMemoryPayload(value, sessionId) {
			if (!isRecord(value) || !isRecord(value.session)) return void 0;
			const session = value.session;
			const carried = value.content === true || Object.hasOwn(value, "summaries") || Object.hasOwn(value, "contentError");
			return {
				session: {
					sessionId: str(session.sessionId) || sessionId,
					known: session.known === true,
					loggedSeq: num(session.loggedSeq),
					consolidatedSeq: num(session.consolidatedSeq),
					caughtUp: session.caughtUp === true,
					pendingTokens: num(session.pendingTokens),
					sessionNode: session.sessionNode === true,
					belongTo: num(session.belongTo),
					deferred: num(session.deferred),
					failed: num(session.failed),
					failedTasks: parseFailedTasks(session.failedTasks),
					error: str(session.error)
				},
				updatedAt: num(value.updatedAt),
				content: carried ? {
					summaries: parseEntries(value.summaries),
					workUnits: parseEntries(value.workUnits),
					summaryCount: num(value.summaryCount),
					workUnitCount: num(value.workUnitCount),
					truncated: value.truncated === true,
					error: str(value.contentError)
				} : void 0
			};
		}
		/**
		* Fold a new answer onto the one on screen.
		*
		* Status is always the newest. Content is only replaced by an answer that
		* carried content, so the poll cannot erase it. An answer whose shelf read
		* failed keeps the content already shown — entries, counts and the truncation
		* flag together, so the header still describes the list under it — and records
		* the error beside it, because a transient hypatia failure should not blank
		* what the reader was looking at.
		*
		* @param previous - the payload on screen, if any.
		* @param next - the answer just parsed.
		* @returns the payload to render.
		*/
		function mergeMemory(previous, next) {
			if (next.content === void 0) return {
				...next,
				content: previous?.content
			};
			if (next.content.error !== "" && previous?.content !== void 0) return {
				...next,
				content: {
					...previous.content,
					error: next.content.error
				}
			};
			return next;
		}
		// \0dsh-hypatia-css:/Users/baihaoran/Code/github.com/tkliuxing/dsh-hypatia-auto-memory/src/client/MemoryView.module.css.mjs
		const css$1 = ".KRU7mq_panel{box-sizing:border-box;width:100%;height:100%;min-height:0;padding:16px;padding-bottom:calc(var(--dsh-composer-height,152px) + 16px);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);flex-direction:column;align-items:center;display:flex;overflow-y:auto}.KRU7mq_column{flex-direction:column;gap:20px;width:100%;min-width:0;max-width:880px;display:flex}.KRU7mq_head{justify-content:space-between;align-items:baseline;gap:12px;display:flex}.KRU7mq_title{color:var(--dsw-alias-label-primary);margin:0;font-size:15px;font-weight:600;line-height:1.4}.KRU7mq_headMeta{align-items:center;gap:10px;display:flex}.KRU7mq_updated{color:var(--dsw-alias-label-tertiary);font-size:12px}.KRU7mq_refresh{appearance:none;border:.5px solid var(--dsw-alias-border-l4);color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;background:0 0;border-radius:8px;padding:2px 8px;font-size:12px}.KRU7mq_refresh:hover{border-color:var(--dsw-alias-label-dimmed);color:var(--dsw-alias-label-primary)}.KRU7mq_refresh:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}.KRU7mq_status,.KRU7mq_hint,.KRU7mq_error,.KRU7mq_notice{margin:0;font-size:12px;line-height:1.6}.KRU7mq_status,.KRU7mq_hint{color:var(--dsw-alias-label-tertiary)}.KRU7mq_error{color:var(--dsw-alias-label-error)}.KRU7mq_notice{color:var(--dsw-alias-label-secondary)}.KRU7mq_group{border-top:.5px solid var(--dsw-alias-border-l2);flex-direction:column;gap:10px;padding-top:16px;display:flex}.KRU7mq_groupTitle{color:var(--dsw-alias-label-primary);align-items:baseline;gap:8px;margin:0;font-size:13px;font-weight:600;display:flex}.KRU7mq_count{color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;font-size:11px;font-weight:400}.KRU7mq_rows{grid-template-columns:max-content minmax(0,1fr);align-items:baseline;gap:7px 20px;margin:0;display:grid}.KRU7mq_row{display:contents}.KRU7mq_label{color:var(--dsw-alias-label-tertiary);white-space:nowrap;font-size:12px}.KRU7mq_value{min-width:0;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums;align-items:baseline;gap:8px;margin:0;font-size:12px;display:flex}.KRU7mq_calm,.KRU7mq_busy{white-space:nowrap;border-radius:6px;padding:1px 6px;font-size:11px}.KRU7mq_calm{color:var(--dsw-alias-label-tertiary);background:var(--dsw-alias-bg-layer-2)}.KRU7mq_busy{color:var(--dsw-alias-label-primary);border:.5px solid var(--dsw-alias-border-l4);background:var(--dsw-alias-bg-layer-3)}.KRU7mq_summarize{appearance:none;border:.5px solid var(--dsw-alias-border-l4);color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;white-space:nowrap;background:0 0;border-radius:6px;padding:1px 8px;font-size:11px}.KRU7mq_summarize:hover:enabled{border-color:var(--dsw-alias-label-dimmed);color:var(--dsw-alias-label-primary)}.KRU7mq_summarize:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}.KRU7mq_summarize:disabled{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-dimmed);cursor:default}.KRU7mq_failures{gap:6px;margin:0;padding:0;list-style:none;display:grid}.KRU7mq_failure{background:var(--dsw-alias-bg-layer-2);border-radius:8px;gap:2px;padding:8px 10px;display:grid}.KRU7mq_failureKind{color:var(--dsw-alias-label-primary);font-size:12px}.KRU7mq_failureError{color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere;font-size:11px;line-height:1.5}.KRU7mq_entries{flex-direction:column;gap:8px;margin:0;padding:0;list-style:none;display:flex}.KRU7mq_entry{border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);border-radius:10px;overflow:hidden}.KRU7mq_entryHead{appearance:none;width:100%;color:inherit;cursor:pointer;font:inherit;text-align:left;background:0 0;border:0;justify-content:space-between;align-items:baseline;gap:12px;padding:8px 12px;display:flex}.KRU7mq_entryHead:hover{background:var(--dsw-alias-bg-layer-3)}.KRU7mq_entryHead:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}.KRU7mq_entryName{min-width:0;color:var(--dsw-alias-label-secondary);font-family:var(--dsw-font-family-mono,ui-monospace, SFMono-Regular, Menlo, monospace);text-overflow:ellipsis;white-space:nowrap;font-size:11px;overflow:hidden}.KRU7mq_entryMeta{flex:none;align-items:baseline;gap:8px;display:flex}.KRU7mq_badge{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-tertiary);white-space:nowrap;border-radius:6px;padding:1px 6px;font-size:11px}.KRU7mq_entryTime{color:var(--dsw-alias-label-quaternary);font-variant-numeric:tabular-nums;white-space:nowrap;font-size:11px}.KRU7mq_entryToggle{color:var(--dsw-alias-label-tertiary);white-space:nowrap;font-size:11px}.KRU7mq_entryBody{border-top:.5px solid var(--dsw-alias-border-l2);overflow-wrap:anywhere;padding:10px 12px;font-size:13px;line-height:1.65}.KRU7mq_entryPreview{color:var(--dsw-alias-label-tertiary);text-overflow:ellipsis;white-space:nowrap;margin:0;padding:0 12px 10px;font-size:12px;line-height:1.5;overflow:hidden}.KRU7mq_hint{border-top:.5px solid var(--dsw-alias-border-l2);padding-top:12px}";
		const tagId$1 = "dsh-hypatia-auto-memory/MemoryView.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$1) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-hypatia-auto-memory";
			tag.dataset.pluginCss = tagId$1;
			tag.textContent = css$1;
			document.head.appendChild(tag);
		}
		var MemoryView_module_css_default = {
			"badge": "KRU7mq_badge",
			"busy": "KRU7mq_busy",
			"calm": "KRU7mq_calm",
			"column": "KRU7mq_column",
			"count": "KRU7mq_count",
			"entries": "KRU7mq_entries",
			"entry": "KRU7mq_entry",
			"entryBody": "KRU7mq_entryBody",
			"entryHead": "KRU7mq_entryHead",
			"entryMeta": "KRU7mq_entryMeta",
			"entryName": "KRU7mq_entryName",
			"entryPreview": "KRU7mq_entryPreview",
			"entryTime": "KRU7mq_entryTime",
			"entryToggle": "KRU7mq_entryToggle",
			"error": "KRU7mq_error",
			"failure": "KRU7mq_failure",
			"failureError": "KRU7mq_failureError",
			"failureKind": "KRU7mq_failureKind",
			"failures": "KRU7mq_failures",
			"group": "KRU7mq_group",
			"groupTitle": "KRU7mq_groupTitle",
			"head": "KRU7mq_head",
			"headMeta": "KRU7mq_headMeta",
			"hint": "KRU7mq_hint",
			"label": "KRU7mq_label",
			"notice": "KRU7mq_notice",
			"panel": "KRU7mq_panel",
			"refresh": "KRU7mq_refresh",
			"row": "KRU7mq_row",
			"rows": "KRU7mq_rows",
			"status": "KRU7mq_status",
			"summarize": "KRU7mq_summarize",
			"title": "KRU7mq_title",
			"updated": "KRU7mq_updated",
			"value": "KRU7mq_value"
		};
		// src/client/MemoryView.tsx
		/**
		* The conversation's Memory tab: what this session has been remembered as, what
		* it was remembered into, and what is stuck.
		*
		* Three sections, in the order a reader wants them: the pipeline's status
		* (watermarks, backlog, failures), then the span summaries consolidation
		* produced, then the work units derived from them. Bodies render through the
		* shell's own `MarkdownText`, so a summary reads exactly like assistant Markdown
		* elsewhere in the GUI and costs no bundle weight.
		*
		* Raw `msg-*` entries are deliberately absent: they hold the conversation
		* verbatim, the reader just wrote them, and the agent is the right reader for
		* them (see `src/memory-api.js` for the same rule on the Host side).
		*
		* Status is polled; content is fetched only when it can have changed — on mount,
		* on a session switch, on a manual refresh, and whenever consolidation advances
		* the session's watermark. Reading the shelf costs hypatia round trips, and
		* consolidation is the only thing that changes it.
		*/
		/** How often the tab re-reads the status half while it is on screen. */
		const POLL_MS = 5e3;
		/**
		* Render the Host's answer to one request.
		*
		* "Nothing to do" and "already queued" are not failures and do not read as one:
		* the request was answered truthfully. Only a refusal — the feature is off, the
		* route is missing, the session is gone — is shown as an error.
		*/
		function noticeFor(result, t) {
			if (result.queued) return {
				kind: "ok",
				text: t("memorySummarizeQueued", {
					from: String(result.fromSeq),
					to: String(result.toSeq)
				})
			};
			switch (result.reason) {
				case SUMMARIZE_REASON.empty: return {
					kind: "ok",
					text: t("memorySummarizeEmpty")
				};
				case SUMMARIZE_REASON.busy: return {
					kind: "ok",
					text: t("memorySummarizeBusy")
				};
				case SUMMARIZE_REASON.disabled: return {
					kind: "error",
					text: t("memorySummarizeDisabled")
				};
				case SUMMARIZE_REASON.unavailable: return {
					kind: "error",
					text: t("memorySummarizeUnavailable")
				};
				case SUMMARIZE_REASON.unknownSession: return {
					kind: "error",
					text: t("memorySummarizeUnknown")
				};
				default: return {
					kind: "error",
					text: t("memorySummarizeUnknownReason", { reason: result.reason })
				};
			}
		}
		/** Local wall-clock stamp for the freshness line. */
		function formatTime(epochMs) {
			if (!Number.isFinite(epochMs) || epochMs <= 0) return "—";
			return new Date(epochMs).toLocaleTimeString();
		}
		/**
		* hypatia stamps `created_at` as `YYYY-MM-DD HH:MM:SS.ffffff`; the microseconds
		* are noise in a row that is 11px tall, so the tab shows down to the minute.
		* Slice rather than `new Date`: the space-separated form is not the ISO shape
		* every engine is required to parse.
		*/
		function formatEntryTime(stamp) {
			return stamp.length >= 16 ? stamp.slice(0, 16).replace("T", " ") : stamp;
		}
		/** The first non-empty line of a body, for a collapsed row's preview. */
		function firstLine(markdown) {
			for (const line of markdown.split("\n")) {
				const trimmed = line.replace(/^[#>\-*\s]+/, "").trim();
				if (trimmed !== "") return trimmed;
			}
			return "";
		}
		/** One collapsible distilled entry. */
		function Entry({ entry, badge, open, onToggle, labels, t }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
				className: MemoryView_module_css_default.entry,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
					type: "button",
					className: MemoryView_module_css_default.entryHead,
					"aria-expanded": open,
					onClick: onToggle,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: MemoryView_module_css_default.entryName,
						children: entry.name
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: MemoryView_module_css_default.entryMeta,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: MemoryView_module_css_default.badge,
								children: badge
							}),
							entry.createdAt !== "" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: MemoryView_module_css_default.entryTime,
								children: formatEntryTime(entry.createdAt)
							}) : null,
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: MemoryView_module_css_default.entryToggle,
								children: open ? t("memoryEntryCollapse") : t("memoryEntryExpand")
							})
						]
					})]
				}), open ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: MemoryView_module_css_default.entryBody,
					children: entry.markdown === "" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: MemoryView_module_css_default.status,
						children: t("memoryEntryEmpty")
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.MarkdownText, {
						text: entry.markdown,
						labels
					})
				}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: MemoryView_module_css_default.entryPreview,
					children: firstLine(entry.markdown)
				})]
			});
		}
		function MemoryView({ sessionId, fetch, summarize, t }) {
			const [payload, setPayload] = (0, react.useState)(void 0);
			const [loading, setLoading] = (0, react.useState)(true);
			const [error, setError] = (0, react.useState)("");
			/** True while the Host is being asked to queue a consolidation. */
			const [summarizing, setSummarizing] = (0, react.useState)(false);
			/** The last explicit request's answer, cleared when the session switches. */
			const [notice, setNotice] = (0, react.useState)(void 0);
			/**
			* The entries the reader opened, by name. Absent means closed, which is the
			* default: a toggle survives the poll that replaces the payload, and an entry
			* a later poll adds starts closed rather than inheriting a neighbour's state.
			*/
			const [overrides, setOverrides] = (0, react.useState)({});
			/** The watermark whose content is already in hand, so a poll never re-reads it. */
			const [contentAt, setContentAt] = (0, react.useState)(void 0);
			const copyLabel = t("memoryCopyCode");
			const copiedLabel = t("memoryCopiedCode");
			const footnotes = t("memoryFootnotes");
			const labels = (0, react.useMemo)(() => ({
				code: {
					copyLabel,
					copiedLabel
				},
				footnotes
			}), [
				copyLabel,
				copiedLabel,
				footnotes
			]);
			/**
			* The session the tab is showing now. A request outlives the session it was
			* made for — a slow shelf read, or a poll already in flight at a switch — and
			* its answer must be dropped rather than folded into the next session's view.
			*/
			const activeSession = (0, react.useRef)(sessionId);
			const load = (0, react.useCallback)(async (content) => {
				const current = () => activeSession.current === sessionId;
				try {
					const next = await fetch(sessionId, { content });
					if (!current()) return;
					setPayload((previous) => mergeMemory(previous, next));
					setError("");
					if (content) setContentAt(next.session.consolidatedSeq);
				} catch (failure) {
					if (!current()) return;
					setError(failure instanceof Error ? failure.message : String(failure));
				} finally {
					if (current()) setLoading(false);
				}
			}, [fetch, sessionId]);
			(0, react.useEffect)(() => {
				activeSession.current = sessionId;
				setPayload(void 0);
				setOverrides({});
				setContentAt(void 0);
				setNotice(void 0);
				setLoading(true);
				load(true);
			}, [load, sessionId]);
			(0, react.useEffect)(() => {
				const timer = setInterval(() => {
					if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
					load(false);
				}, POLL_MS);
				return () => clearInterval(timer);
			}, [load]);
			(0, react.useEffect)(() => {
				const at = payload?.session.consolidatedSeq;
				if (at === void 0 || contentAt === void 0) return;
				if (at !== contentAt) load(true);
			}, [
				payload?.session.consolidatedSeq,
				contentAt,
				load
			]);
			const toggle = (0, react.useCallback)((name, open) => {
				setOverrides((current) => ({
					...current,
					[name]: !open
				}));
			}, []);
			/**
			* Ask the Host to consolidate this session now.
			*
			* Only queues: the summary is written in the background, so the answer says
			* what was accepted rather than what was written. A queued request refreshes
			* the status so the "behind" figure catches up with the next poll; the
			* watermark watch above then re-reads the shelf when consolidation lands.
			*/
			const onSummarize = (0, react.useCallback)(() => {
				setSummarizing(true);
				setNotice(void 0);
				(async () => {
					try {
						const result = await summarize(sessionId);
						if (activeSession.current !== sessionId) return;
						setNotice(noticeFor(result, t));
						if (result.queued) load(false);
					} catch (failure) {
						if (activeSession.current !== sessionId) return;
						setNotice({
							kind: "error",
							text: t("memorySummarizeFailed", { message: failure instanceof Error ? failure.message : String(failure) })
						});
					} finally {
						if (activeSession.current === sessionId) setSummarizing(false);
					}
				})();
			}, [
				load,
				sessionId,
				summarize,
				t
			]);
			const session = payload?.session;
			const content = payload?.content;
			const summaries = content?.summaries ?? [];
			const workUnits = content?.workUnits ?? [];
			const renderEntries = (entries, kind) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
				className: MemoryView_module_css_default.entries,
				children: entries.map((entry) => {
					const open = overrides[entry.name] === true;
					return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Entry, {
						entry,
						badge: kind === "summary" ? t("memoryTier", { level: String(entry.level) }) : t("memoryWorkUnit"),
						open,
						onToggle: () => toggle(entry.name, open),
						labels,
						t
					}, entry.name);
				})
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: MemoryView_module_css_default.panel,
				"data-conversation-composer-overlay": "",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: MemoryView_module_css_default.column,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
							className: MemoryView_module_css_default.head,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
								className: MemoryView_module_css_default.title,
								children: t("memoryTitle")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: MemoryView_module_css_default.headMeta,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: MemoryView_module_css_default.updated,
									children: t("memoryUpdatedAt", { time: formatTime(payload?.updatedAt ?? 0) })
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: MemoryView_module_css_default.refresh,
									onClick: () => {
										load(true);
									},
									children: t("memoryRefresh")
								})]
							})]
						}),
						error !== "" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: MemoryView_module_css_default.error,
							role: "status",
							children: t("memoryLoadFailed", { message: error })
						}) : null,
						notice !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: notice.kind === "ok" ? MemoryView_module_css_default.notice : MemoryView_module_css_default.error,
							role: "status",
							children: notice.text
						}) : null,
						loading && payload === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: MemoryView_module_css_default.status,
							children: t("memoryLoading")
						}) : session === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: MemoryView_module_css_default.status,
							children: t("memoryNoSnapshot")
						}) : !session.known ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: MemoryView_module_css_default.status,
							children: t("memoryUnknown")
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("section", {
							className: MemoryView_module_css_default.group,
							"aria-label": t("memoryTitle"),
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dl", {
								className: MemoryView_module_css_default.rows,
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: MemoryView_module_css_default.row,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
											className: MemoryView_module_css_default.label,
											children: t("memoryLogged")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
											className: MemoryView_module_css_default.value,
											children: t("memorySeqValue", { seq: String(session.loggedSeq) })
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: MemoryView_module_css_default.row,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
											className: MemoryView_module_css_default.label,
											children: t("memoryConsolidated")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dd", {
											className: MemoryView_module_css_default.value,
											children: [
												t("memorySeqValue", { seq: String(session.consolidatedSeq) }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: session.caughtUp ? MemoryView_module_css_default.calm : MemoryView_module_css_default.busy,
													children: session.caughtUp ? t("memoryCaughtUp") : t("memoryBehind", { behind: String(consolidationGap(session)) })
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
													type: "button",
													className: MemoryView_module_css_default.summarize,
													disabled: summarizing || !canSummarize(session),
													title: t("memorySummarizeHint"),
													onClick: onSummarize,
													children: summarizing ? t("memorySummarizing") : t("memorySummarize")
												})
											]
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: MemoryView_module_css_default.row,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
											className: MemoryView_module_css_default.label,
											children: t("memoryPending")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
											className: MemoryView_module_css_default.value,
											children: t("memoryPendingValue", { tokens: String(session.pendingTokens) })
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: MemoryView_module_css_default.row,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
											className: MemoryView_module_css_default.label,
											children: t("memorySessionNode")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
											className: MemoryView_module_css_default.value,
											children: session.sessionNode ? t("memorySessionNodeYes") : t("memorySessionNodeNo")
										})]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: MemoryView_module_css_default.row,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
											className: MemoryView_module_css_default.label,
											children: t("memoryBelongTo")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
											className: MemoryView_module_css_default.value,
											children: t("memoryBelongToValue", { count: String(session.belongTo) })
										})]
									}),
									session.deferred > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: MemoryView_module_css_default.row,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", {
											className: MemoryView_module_css_default.label,
											children: t("memoryDeferred")
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
											className: MemoryView_module_css_default.value,
											children: String(session.deferred)
										})]
									}) : null
								]
							})
						}),
						session !== void 0 && (session.failed > 0 || session.failedTasks.length > 0) ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
							className: MemoryView_module_css_default.group,
							"aria-label": t("memoryFailedTitle"),
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
								className: MemoryView_module_css_default.groupTitle,
								children: t("memoryFailedTitle")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("ul", {
								className: MemoryView_module_css_default.failures,
								children: [session.failedTasks.map((task, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
									className: MemoryView_module_css_default.failure,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: MemoryView_module_css_default.failureKind,
										children: t("memoryFailedItem", {
											kind: task.kind,
											attempts: String(task.attempts)
										})
									}), task.error !== "" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: MemoryView_module_css_default.failureError,
										children: task.error
									}) : null]
								}, `${task.kind}-${String(index)}`)), session.failedTasks.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", {
									className: MemoryView_module_css_default.failure,
									children: session.error
								}) : null]
							})]
						}) : null,
						content !== void 0 && content.error !== "" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
							className: MemoryView_module_css_default.group,
							"aria-label": t("memoryContentTitle"),
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
								className: MemoryView_module_css_default.groupTitle,
								children: t("memoryContentTitle")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: MemoryView_module_css_default.error,
								role: "status",
								children: t("memoryContentFailed", { message: content.error })
							})]
						}) : null,
						content !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
								className: MemoryView_module_css_default.group,
								"aria-label": t("memorySummariesTitle"),
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h3", {
									className: MemoryView_module_css_default.groupTitle,
									children: [t("memorySummariesTitle"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: MemoryView_module_css_default.count,
										children: t("memoryCount", {
											shown: String(summaries.length),
											total: String(content.summaryCount)
										})
									})]
								}), summaries.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: MemoryView_module_css_default.status,
									children: t("memoryNoSummaries")
								}) : renderEntries(summaries, "summary")]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
								className: MemoryView_module_css_default.group,
								"aria-label": t("memoryWorkUnitsTitle"),
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h3", {
									className: MemoryView_module_css_default.groupTitle,
									children: [t("memoryWorkUnitsTitle"), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: MemoryView_module_css_default.count,
										children: t("memoryCount", {
											shown: String(workUnits.length),
											total: String(content.workUnitCount)
										})
									})]
								}), workUnits.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: MemoryView_module_css_default.status,
									children: t("memoryNoWorkUnits")
								}) : renderEntries(workUnits, "workUnit")]
							}),
							content.truncated ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: MemoryView_module_css_default.hint,
								children: t("memoryTruncated")
							}) : null,
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: MemoryView_module_css_default.hint,
								children: t("memoryHint")
							})
						] }) : null
					]
				})
			});
		}
		// \0dsh-hypatia-css:/Users/baihaoran/Code/github.com/tkliuxing/dsh-hypatia-auto-memory/src/client/MemoryModeChip.module.css.mjs
		const css = ".Cv9zqa_wrap{align-items:center;gap:4px;min-width:0;display:inline-flex}.Cv9zqa_chip{border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-pill,999px);height:22px;color:var(--dsw-alias-label-secondary);font:inherit;white-space:nowrap;cursor:pointer;background:0 0;align-items:center;gap:4px;padding:0 7px;font-size:12px;line-height:1;display:inline-flex}.Cv9zqa_chip:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}.Cv9zqa_chip:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}.Cv9zqa_chip:disabled{opacity:.6;cursor:default}.Cv9zqa_off{color:var(--dsw-alias-label-tertiary)}.Cv9zqa_dot{background:var(--dsw-alias-state-success,#22a06b);border-radius:50%;flex:none;width:6px;height:6px}.Cv9zqa_off .Cv9zqa_dot{background:var(--dsw-alias-label-tertiary)}.Cv9zqa_error{text-overflow:ellipsis;white-space:nowrap;max-width:160px;color:var(--dsw-alias-state-danger,#d84a4a);font-size:11px;overflow:hidden}";
		const tagId = "dsh-hypatia-auto-memory/MemoryModeChip.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-hypatia-auto-memory";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}
		var MemoryModeChip_module_css_default = {
			"chip": "Cv9zqa_chip",
			"dot": "Cv9zqa_dot",
			"error": "Cv9zqa_error",
			"off": "Cv9zqa_off",
			"wrap": "Cv9zqa_wrap"
		};
		// src/client/MemoryModeChip.tsx
		/**
		* Composer chip for the session-level long-term memory switch.
		*
		* It lives in `conversation.input.left`, the same row as the permission and
		* plan controls, and is rendered for blank hero sessions too because the host
		* InputBar renders that row whenever a sessionId exists. State comes from the
		* Host projection `hypatiaMemoryMode`; a click executes `/memory on|off`
		* through `remote.commands`, the exact path a typed slash command takes.
		*
		* There is no optimistic long-lived state: while the command is in flight the
		* button is disabled, and the next projection frame is what flips the label. A
		* failed command leaves the old state and shows the reason.
		*/
		function MemoryModeChip({ sessionId, useProjection, setMemoryMode, t }) {
			const mode = useProjection("hypatiaMemoryMode");
			const [pending, setPending] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const alive = (0, react.useRef)(true);
			(0, react.useEffect)(() => {
				alive.current = true;
				return () => {
					alive.current = false;
				};
			}, []);
			if (mode === void 0) return null;
			const enabled = mode.enabled;
			const toggle = () => {
				if (pending) return;
				setPending(true);
				setError(null);
				setMemoryMode(sessionId, !enabled).then((failure) => {
					if (!alive.current) return;
					setPending(false);
					if (failure !== null) setError(failure);
				}, (reason) => {
					if (!alive.current) return;
					setPending(false);
					setError(reason instanceof Error ? reason.message : String(reason));
				});
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: MemoryModeChip_module_css_default.wrap,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
					type: "button",
					className: enabled ? MemoryModeChip_module_css_default.chip : `${MemoryModeChip_module_css_default.chip} ${MemoryModeChip_module_css_default.off}`,
					"aria-pressed": enabled,
					"aria-label": enabled ? t("memoryChipOnAria") : t("memoryChipOffAria"),
					title: t("memoryChipTitle"),
					disabled: pending,
					onClick: toggle,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: MemoryModeChip_module_css_default.dot,
						"aria-hidden": true
					}), enabled ? t("memoryChipOn") : t("memoryChipOff")]
				}), error !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: MemoryModeChip_module_css_default.error,
					role: "alert",
					title: error,
					children: t("memoryChipError")
				})]
			});
		}
		// src/client/memory-mode-command.ts
		/**
		* Run `/memory on|off` for one session.
		*
		* @param commands - the Host commands Remote, or undefined when the service is absent.
		* @param sessionId - session to switch.
		* @param enabled - desired value.
		* @param fallback - localized generic failure text for a malformed/silent refusal.
		* @returns null on success; a user-visible failure string otherwise.
		*/
		async function executeMemoryModeCommand(commands, sessionId, enabled, fallback = "Toggle failed") {
			if (commands === void 0 || typeof commands.execute !== "function") return fallback;
			const command = enabled ? "/memory on" : "/memory off";
			try {
				const result = await commands.execute(sessionId, command, []);
				if (!result?.ok) {
					const message = result?.error?.message ?? fallback;
					const code = result?.error?.code;
					return code === void 0 ? message : `${message} (${code})`;
				}
				if (result.value === void 0) return `unknown command: ${command}`;
				const outcome = result.value.result ?? result.value;
				if (outcome.kind !== "success") return outcome.text ?? fallback;
				return null;
			} catch (error) {
				return error instanceof Error ? error.message : String(error);
			}
		}
		// src/client/plugin-card-seat.ts
		/**
		* Which seat the settings card occupies on the harness that is running.
		*
		* dsh 0.2.3+ ships the sidebar Plugins page and its keyed
		* `plugins.bundle.config` seat, declared by `@deepseek-ai/dsh-client-ui-plugin-manager`.
		* The old `settings.plugins.tab` fallback belonged to
		* `@deepseek-ai/dsh-client-ui-settings-plugins`, which stopped being published
		* after the 0.2.2 line — below the dsh floor this package now supports — so the
		* card only ever targets the official keyed seat.
		*
		* The slot registry shape this module uses:
		*
		* - The harness declares the official seat before an external plugin's
		*   `apply()` runs; a late declaration is covered by `slots/changed`.
		* - `register` throws for an undeclared seat. That refusal is reported once
		*   per seat for a diagnostic; a later declaration retries and takes the seat.
		* - `slots/changed` is emitted synchronously from inside `register` and its
		*   disposer, so the latch below prevents a re-entrant reconcile from
		*   registering the card twice.
		*
		* This module holds the policy and no client-SDK import, so it is unit-tested
		* with a fake registry.
		*
		* @module dsh-hypatia-auto-memory/client/plugin-card-seat
		*/
		/** The official keyed seat on the sidebar Plugins page, keyed by bundle package name. */
		const BUNDLE_CONFIG_SEAT = "plugins.bundle.config";
		/**
		* Install the card into the official bundle-config seat, retrying if the seat
		* is declared later (the `slots/changed` event).
		*
		* @param host - the client context's slot registry and event bus.
		* @param seats - the seat contribution and an optional refusal diagnostic.
		* @returns one disposer that removes the card and stops watching.
		*/
		function installPluginCard(host, seats) {
			/** The live official registration, while the card occupies the seat. */
			let official;
			let stopped = false;
			let reconciling = false;
			let refused = false;
			const reconcile = () => {
				if (stopped || reconciling || official !== void 0) return;
				reconciling = true;
				try {
					try {
						const dispose = seats.official();
						if (dispose === void 0) return;
						official = dispose;
					} catch (error) {
						if (!refused) {
							refused = true;
							seats.onRefused?.(BUNDLE_CONFIG_SEAT, error);
						}
					}
				} finally {
					reconciling = false;
				}
			};
			reconcile();
			const stopWatching = host.on?.("slots/changed", () => {
				reconcile();
			});
			return () => {
				stopped = true;
				stopWatching?.();
				const dispose = official;
				official = void 0;
				dispose?.();
			};
		}
		// src/client/index.tsx
		/** The bundle's npm package name: the key the official seat identifies it by. */
		const BUNDLE_NAME = "dsh-hypatia-auto-memory";
		const APPLY_CLAIM = "__dshHypatiaAutoMemoryApplied";
		function claimApply() {
			const scope = globalThis;
			if (scope[APPLY_CLAIM] === true) return false;
			scope[APPLY_CLAIM] = true;
			return true;
		}
		function releaseApply() {
			delete globalThis[APPLY_CLAIM];
		}
		/**
		* Required client services: slots, locale, the settings domain's shared
		* configuration forms, and the Host Remote facade. Each Remote namespace is
		* its own service; `remote.session` must be declared here or reading a
		* session-scoped slot throws.
		*
		* `remote.models` is deliberately NOT declared. The Host mounts that namespace
		* only when it has an LLM and a default-model service, so declaring it here
		* would keep this plugin from ever applying on a healthy no-LLM deployment.
		* `loadModelDirectory` reads it with `ctx.get`, which needs no inject
		* requirement (see `model-catalog-remote.ts`).
		*/
		const inject = [
			"slots",
			"configForms",
			"locale",
			"remote",
			"remote.session"
		];
		/** Mount the browser half. */
		function apply(ctx) {
			if (!claimApply()) return;
			const configForms = ctx.get("configForms");
			const form = configForms.get(NS);
			const locale = ctx.get("locale");
			ctx.effect(() => locale.register(NS, {
				zh,
				en
			}), "dsh-hypatia-auto-memory: locale dictionaries");
			const t = locale.bind(NS);
			const loadModelCatalog = () => loadModelDirectory({ models: ctx.get("remote.models") });
			const loadShelfInventory = fetchShelves;
			const renderCard = (seat) => (props) => (0, react.createElement)(SettingsCard, {
				scope: form,
				loadModelCatalog,
				loadShelfInventory,
				seat,
				...props
			});
			const unregister = ctx.effect(() => configForms.whileServed([NS], () => installPluginCard(ctx, {
				official: () => ctx.slots.register({
					name: BUNDLE_CONFIG_SEAT,
					key: BUNDLE_NAME,
					locale: NS
				}, renderCard("official")),
				onRefused: (seat, error) => {
					console.warn(`[${BUNDLE_NAME}] configuration card refused by slot "${seat}"`, error);
				}
			})), "dsh-hypatia-auto-memory: configuration card seat");
			const unregisterMemoryView = ctx.slots.inject("conversation.view", () => ctx.slots.register({
				name: "conversation.view",
				id: "memory",
				order: 20,
				locale: NS,
				label: () => t("viewMemory"),
				inject: () => ({
					fetch: fetchMemory,
					summarize: summarizeMemory
				})
			}, MemoryView));
			const unregisterMemoryChip = ctx.slots.inject("conversation.input.left", () => ctx.slots.register({
				name: "conversation.input.left",
				id: "memory-mode",
				order: 30,
				locale: NS,
				inject: () => ({ setMemoryMode: (sessionId, enabled) => executeMemoryModeCommand(ctx.get("remote.commands"), sessionId, enabled, t("memoryChipError")) })
			}, MemoryModeChip));
			ctx.effect(() => () => {
				unregister();
				unregisterMemoryView();
				unregisterMemoryChip();
				releaseApply();
			});
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map