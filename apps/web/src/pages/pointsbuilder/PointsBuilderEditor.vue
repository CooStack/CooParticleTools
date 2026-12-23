<script setup lang="ts">
import { THEME_OPTIONS } from '../../modules/theme/options.js';
import SharedIcon from '../../components/SharedIcon.vue';
import { iconUrl } from '../../modules/controls/icon.ts';
import '../../assets/styles/managed-workspace-editor.css';

withDefaults(defineProps<{ composition?: boolean }>(), { composition: false });

const params = new URLSearchParams(window.location.search);
const managedWorkspace = params.get('managedWorkspace') === '1';
const emitter = params.get('pointsBuilderContext') === 'generator';
const display = params.get('pointsBuilderContext') === 'display';
const panelToggleIcon = iconUrl('chevron-right');
</script>

<template>
<div id="app" :data-managed-workspace="managedWorkspace || undefined">
    <header class="topbar workspace-editor-toolbar">
        <div class="topbar-left workspace-editor-identity">
            <a v-if="composition" id="btnBackComposition" class="btn editor-back" href="javascript:void(0)"><SharedIcon name="chevron-right" /><span>返回 CompositionBuilder</span></a>
            <a v-else-if="emitter" id="btnPointsBuilderEmitterReturn" class="btn editor-back" href="javascript:void(0)"><SharedIcon name="chevron-right" /><span>返回 EmitterGenerator</span></a>
            <a v-else-if="!managedWorkspace && !display" id="btnPointsBuilderHome" class="btn editor-back" href="./index.html" data-spa-route="workbench"><SharedIcon name="chevron-right" /><span>项目</span></a>
            <div class="brand">
                <div class="brand-title workspace-editor-title"><SharedIcon class="project-icon" name="coo-pointsbuilder" /><span>PointsBuilder 可视化构建器</span></div>
                <div v-if="composition" class="brand-sub">卡片编辑 / Three.js 预览 / 共享预设与设置</div>
                <div v-else class="brand-sub">卡片编辑 / Three.js 预览 / Kotlin 导出</div>
            </div>
        </div>

        <div v-if="composition" class="topbar-tools workspace-editor-actions">
            <button id="btnSnapTools" class="btn tool-btn" type="button" title="选择启用的吸附模式" aria-haspopup="dialog" aria-expanded="false" aria-controls="snapToolsPopover"><SharedIcon name="magnet" /><span>吸附工具</span></button>
            <button id="btnSnapRenderSettings" class="btn tool-btn" title="吸附渲染设置"><SharedIcon name="settings-2" /><span>吸附渲染</span></button>
            <button id="btnLocalRotate" class="btn tool-btn" title="本地旋转：先选卡片，再点锚点并拖动旋转"><SharedIcon name="coo-local-rotate" /><span>本地旋转</span></button>
        </div>

        <div class="topbar-right workspace-editor-actions">
            <button id="btnHotkeys" class="btn"><SharedIcon name="settings-2" /><span>设置</span></button>
            <button id="btnFullscreen" class="btn"><SharedIcon name="maximize" /><span>预览全屏</span></button>
            <button id="btnResetCamera" class="btn"><SharedIcon name="coo-reset-camera" /><span>重置镜头</span></button>

            <span v-show="!managedWorkspace" class="sep"></span>

            <button v-show="!managedWorkspace" id="btnSaveJson" class="btn">导出 JSON</button>
            <button v-if="!display" v-show="!managedWorkspace" id="btnLoadJson" class="btn">导入 JSON</button>
            <div class="topbar-menu">
                <button class="btn topbar-menu-trigger" type="button"><span>预设</span><SharedIcon class="menu-chevron" name="chevron-right" /></button>
                <div class="topbar-submenu">
                    <button id="btnSavePreset" class="btn" type="button">保存预设</button>
                    <button id="btnApplyPreset" class="btn" type="button">应用预设</button>
                </div>
            </div>
            <button id="btnEditVariables" class="btn">变量</button>
            <input id="fileJson" type="file" accept="application/json" hidden/>
            <input id="fileBuilderJson" type="file" accept="application/json" hidden/>
            <input id="filePresetJson" type="file" accept=".zip,.json,application/zip,application/json" hidden/>
            <button id="btnReset" class="btn danger">重置</button>
            <div class="proj-name">
                <span>项目名</span>
                <input id="inpProjectName" class="input proj-input" placeholder="未命名"/>
            </div>
        </div>
    </header>

    <div v-if="!composition" id="pointsTools" class="points-tools" role="toolbar" aria-label="点阵编辑工具" aria-orientation="horizontal">
        <div class="points-tools-group points-selection-modes surface" role="group" aria-label="框选模式">
            <button class="btn" type="button" data-point-tool="select-points" title="框选端点、位置点与贝塞尔控制点（Shift+V）" aria-pressed="false"><SharedIcon name="mouse-pointer-2" /><span>选择点</span></button>
            <button class="btn" type="button" data-point-tool="select-cards" title="框选整张粒子卡片" aria-pressed="true"><SharedIcon name="coo-point-selection" /><span>选择卡片</span></button>
        </div>
        <div class="points-tools-group surface" role="group" aria-label="变换">
            <button class="btn" type="button" data-point-tool="move" title="移动选中的点或卡片（V）" aria-pressed="false"><SharedIcon name="move" /><span>移动</span></button>
            <button class="btn" type="button" data-point-tool="rotate" title="旋转选中的卡片" aria-pressed="false"><SharedIcon name="rotate-cw" /><span>旋转</span></button>
            <button class="btn" type="button" data-point-tool="scale" title="使用三轴手柄缩放选中图形" aria-pressed="false"><SharedIcon name="coo-scale" /><span>缩放</span></button>
            <button id="btnLocalRotate" class="btn" type="button" title="本地旋转：先选卡片，再点锚点并拖动旋转"><SharedIcon name="coo-local-rotate" /><span>本地旋转</span></button>
            <button class="btn" type="button" data-point-tool="mirror" title="按当前镜像平面复制选中的卡片或参考线"><SharedIcon name="flip-horizontal" /><span>镜像复制</span></button>
        </div>
        <div class="points-tools-group surface" role="group" aria-label="阵列">
            <button class="btn" type="button" data-point-tool="repeat" title="将选中图形放入旋转嵌套组，编辑半径和置换个数"><SharedIcon name="coo-rotation-array" /><span>旋转置换</span></button>
            <button class="btn" type="button" data-point-tool="ring" title="打开环形放置工具"><SharedIcon name="circle-dot" /><span>环形放置</span></button>
        </div>
        <div class="points-tools-group surface" role="group" aria-label="绘制与拾取">
            <button class="btn" type="button" data-point-tool="line" title="在当前吸附平面绘制直线" aria-pressed="false"><SharedIcon name="coo-line-segment" /><span>直线</span></button>
            <button class="btn" type="button" data-point-tool="triangle" title="拾取三个点创建填充三角形" aria-pressed="false"><SharedIcon name="triangle" /><span>三角形</span></button>
            <button class="btn" type="button" data-point-tool="bezier" title="创建贝塞尔曲线" aria-pressed="false"><SharedIcon name="spline" /><span>贝塞尔</span></button>
            <button class="btn" type="button" data-point-tool="measure" title="测量两点距离"><SharedIcon name="ruler" /><span>测距</span></button>
        </div>
        <div class="points-tools-group surface" role="group" aria-label="吸附">
            <button id="btnSnapTools" class="btn" type="button" title="选择启用的吸附模式" aria-haspopup="dialog" aria-expanded="false" aria-controls="snapToolsPopover"><SharedIcon name="magnet" /><span>吸附</span></button>
            <button id="btnSnapRenderSettings" class="btn" type="button" title="吸附渲染设置"><SharedIcon name="settings-2" /><span>吸附渲染</span></button>
        </div>
    </div>

    <div id="snapToolsPopover" class="snap-render-popover snap-tools-popover hidden" role="dialog" aria-label="吸附工具">
        <div class="snap-render-popover-title">吸附工具</div>
        <div id="snapModeCards" class="snap-mode-cards" role="group" aria-label="吸附模式">
            <div class="snap-mode-card-shell" data-snap-mode-shell="line_division">
                <button class="snap-mode-card" type="button" data-snap-mode="line_division" aria-pressed="false">
                    <span class="snap-mode-card-title">N分点</span>
                    <span class="snap-mode-card-detail" data-snap-mode-detail>已关闭</span>
                </button>
                <label class="snap-mode-range">
                    <span>距离</span>
                    <input id="inpSnapLineDivisionRange" class="input snap-mode-range-input" data-snap-range-mode="line_division"
                           type="number" value="0.5" step="0.01" min="0.000001" aria-label="N分点吸附生效距离"
                           title="指针距离分点小于该值时吸附"/>
                </label>
            </div>
            <div class="snap-mode-card-shell" data-snap-mode-shell="reference_guide">
                <button class="snap-mode-card" type="button" data-snap-mode="reference_guide" aria-pressed="false">
                    <span class="snap-mode-card-title">参考线</span>
                    <span class="snap-mode-card-detail" data-snap-mode-detail>投影吸附（不含端点）</span>
                </button>
                <label class="snap-mode-range">
                    <span>距离</span>
                    <input id="inpSnapReferenceGuideRange" class="input snap-mode-range-input" data-snap-range-mode="reference_guide"
                           type="number" value="0.5" step="0.01" min="0.000001" aria-label="参考线吸附生效距离"
                           title="指针距离参考线投影小于该值时吸附"/>
                </label>
            </div>
            <div class="snap-mode-card-shell" data-snap-mode-shell="reference_endpoint">
                <button class="snap-mode-card" type="button" data-snap-mode="reference_endpoint" aria-pressed="false">
                    <span class="snap-mode-card-title">参考端点</span>
                    <span class="snap-mode-card-detail" data-snap-mode-detail>暂无端点</span>
                </button>
                <label class="snap-mode-range">
                    <span>距离</span>
                    <input id="inpSnapReferenceEndpointRange" class="input snap-mode-range-input" data-snap-range-mode="reference_endpoint"
                           type="number" value="0.5" step="0.01" min="0.000001" aria-label="参考端点吸附生效距离"
                           title="指针距离参考端点小于该值时吸附"/>
                </label>
            </div>
            <div class="snap-mode-card-shell" data-snap-mode-shell="geometry_center">
                <button class="snap-mode-card" type="button" data-snap-mode="geometry_center" aria-pressed="false">
                    <span class="snap-mode-card-title">中心</span>
                    <span class="snap-mode-card-detail" data-snap-mode-detail>已关闭</span>
                </button>
                <label class="snap-mode-range">
                    <span>距离</span>
                    <input id="inpSnapGeometryCenterRange" class="input snap-mode-range-input" data-snap-range-mode="geometry_center"
                           type="number" value="0.5" step="0.01" min="0.000001" aria-label="中心吸附生效距离"
                           title="指针距离图形中心小于该值时吸附"/>
                </label>
            </div>
            <div class="snap-mode-card-shell" data-snap-mode-shell="grid">
                <button class="snap-mode-card" type="button" data-snap-mode="grid" aria-pressed="false">
                    <span class="snap-mode-card-title">网格</span>
                    <span class="snap-mode-card-detail" data-snap-mode-detail>已关闭</span>
                </button>
                <label class="snap-mode-range">
                    <span>距离</span>
                    <input id="inpSnapGridRange" class="input snap-mode-range-input" data-snap-range-mode="grid"
                           type="number" value="0.5" step="0.01" min="0.000001" aria-label="网格吸附生效距离"
                           title="指针距离网格交点小于该值时吸附"/>
                </label>
            </div>
            <div class="snap-mode-card-shell" data-snap-mode-shell="particle">
                <button class="snap-mode-card" type="button" data-snap-mode="particle" aria-pressed="false">
                    <span class="snap-mode-card-title">粒子点</span>
                    <span class="snap-mode-card-detail" data-snap-mode-detail>已关闭</span>
                </button>
                <label class="snap-mode-range">
                    <span>距离</span>
                    <input id="inpSnapParticleRange" class="input snap-mode-range-input" data-snap-range-mode="particle"
                           type="number" value="0.35" step="0.01" min="0.000001" aria-label="粒子点吸附生效距离"
                           title="指针距离粒子点小于该值时吸附"/>
                </label>
            </div>
        </div>
        <div class="snap-mode-state" hidden aria-hidden="true">
            <input id="chkSnapGrid" type="checkbox" checked/>
            <input id="chkSnapParticle" type="checkbox" checked/>
            <input id="chkSnapReferenceGuides" type="checkbox" checked/>
            <input id="chkSnapReferenceEndpoints" type="checkbox" checked/>
        </div>
        <div class="settings-note">点击卡片切换启用状态；距离是该模式的最大生效距离（世界坐标）。</div>
    </div>

    <div id="snapRenderPopover" class="snap-render-popover hidden" role="dialog" aria-label="吸附渲染设置">
        <div class="snap-render-popover-title">吸附渲染设置</div>
        <div class="settings-form">
            <label class="chk settings-toggle">
                <input id="chkShowGeometryCenters" type="checkbox" checked/>
                <span>图形中心渲染</span>
            </label>
            <div class="settings-row">
                <div class="settings-label">直线分点</div>
                <input id="inpLineDivisionPoints" class="input" type="number" value="0" step="1" min="0" max="64"
                       title="0 关闭；1 显示中点；2 显示三分点"/>
            </div>
            <div class="settings-block">
                <div class="settings-label">吸附优先级</div>
                <div id="snapPriorityList" class="snap-priority-list" aria-label="吸附优先级"></div>
            </div>
            <div class="settings-note">列表越靠上优先级越高；参考线默认作为投影吸附兜底。</div>
            <div class="settings-note">0 关闭；1 中点；2 三分点。</div>
        </div>
    </div>

    <main class="layout">
        <aside class="panel left">
            <div class="panel-title builder-column-title">
                <span id="builderColumnTitleLabel">构建列</span>
                <div id="builderColumnTabs" class="builder-column-tabs" role="tablist" aria-label="构建列页面">
                    <button id="btnBuilderColumnTab" class="builder-column-tab active" type="button" role="tab" aria-selected="true">Builder</button>
                    <button id="btnReferenceGuidesTab" class="builder-column-tab" type="button" role="tab" aria-selected="false">参考线</button>
                    <button v-if="composition" id="btnCompositionColumnTab" class="builder-column-tab" type="button" role="tab" aria-selected="false">Composition 参考</button>
                </div>
            </div>
            <div id="cardsRoot" class="cards" role="tabpanel" aria-label="Builder 编辑器"></div>
            <div id="referenceGuidesRoot" class="reference-guides-root" role="tabpanel" aria-label="参考线" hidden></div>
            <div v-if="composition" id="compositionReferenceRoot" class="composition-reference-root" role="tabpanel" aria-label="Composition 参考点" hidden></div>
            <div id="builderColumnFootnote" class="panel-footnote">
                拖拽 ≡ 排序；长按左键可框选多卡片；子元素可放入父卡片。
            </div>
        </aside>

        <div class="resizer resizer-left" data-resizer="left" aria-hidden="true"></div>

        <section class="viewer">
            <div class="viewer-hud">
                <div class="hud-left surface">
                    <div id="statusLinePick" class="badge hidden"></div>
                    <div v-if="!composition" id="statusSnapMode" class="badge hidden"></div>
                    <div id="statusPoints" class="badge">点数：</div>
                </div>
                <div class="hud-right surface">
                    <label class="chk">
                        <span style="opacity:.7;">吸附平面</span>
                        <select id="selSnapPlane" class="input plane-select">
                            <option value="XZ">XZ</option>
                            <option value="XY">XY</option>
                            <option value="ZY">ZY</option>
                        </select>
                    </label>
                    <label class="chk">
                        <span style="opacity:.7;">镜像平面</span>
                        <select id="selMirrorPlane" class="input plane-select">
                            <option value="XZ">XZ</option>
                            <option value="XY">XY</option>
                            <option value="ZY">ZY</option>
                        </select>
                    </label>
                </div>
            </div>
            <div id="threeHost" class="three-host"></div>
        </section>

        <div class="resizer resizer-right" data-resizer="right" aria-hidden="true"></div>

        <aside class="panel right">
            <div class="panel-title right-panel-title">
                <span>卡片编辑</span>
                <div class="right-tabs" role="tablist" aria-label="右侧面板">
                    <button id="btnRightParamsTab" class="right-tab active" type="button" role="tab"
                            aria-selected="true" aria-controls="rightParamsPage">参数</button>
                    <button id="btnRightPresetsTab" class="right-tab" type="button" role="tab"
                            aria-selected="false" aria-controls="rightPresetsPage">预设</button>
                    <button id="btnRightInstancesTab" class="right-tab" type="button" role="tab"
                            aria-selected="false" aria-controls="rightInstancesPage">实例 ID</button>
                    <button id="btnRightKotlinTab" class="right-tab" type="button" role="tab"
                            aria-selected="false" aria-controls="rightKotlinPage">Kotlin</button>
                </div>
            </div>
            <section id="rightParamsPage" class="right-page right-params-page active" role="tabpanel"
                     aria-labelledby="btnRightParamsTab">
                <div id="paramEditorStatus" class="param-editor-status">选择左侧卡片后编辑参数</div>
                <div id="paramEditorSyncHint" class="param-editor-sync-hint hidden"></div>
                <div id="paramEditorHost" class="param-editor-host"></div>
            </section>
            <section id="rightPresetsPage" class="right-page right-presets-page" role="tabpanel"
                     aria-labelledby="btnRightPresetsTab">
                <div class="preset-library-head">
                    <div id="presetLibraryStatus" class="preset-library-status"></div>
                    <div class="preset-library-actions">
                        <button id="btnPresetExportZip" class="btn" type="button">导出预设</button>
                        <button id="btnPresetImportFolder" class="btn" type="button">导入文件夹</button>
                        <button id="btnPresetImportZip" class="btn" type="button">导入 ZIP</button>
                        <button id="btnPresetCreateLibraryGroup" class="btn icon preset-library-add-group-btn" type="button"
                                title="新建分组" aria-label="新建分组">
                            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H10l2 2h5.5A2.5 2.5 0 0 1 20 9.5v7A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-9ZM12 10v6m-3-3h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                        </button>
                    </div>
                </div>
                <div id="presetLibraryList" class="preset-library-list"></div>
            </section>
            <section id="rightInstancesPage" class="right-page right-instances-page" role="tabpanel"
                     aria-labelledby="btnRightInstancesTab">
                <div id="builderInstanceRegistryStatus" class="instance-registry-status">
                    <span id="builderInstanceRegistrySummary"></span>
                    <button id="btnClearUnreferencedBuilderInstances" class="btn small danger" type="button" hidden>
                        清空0引用实例
                    </button>
                </div>
                <div id="builderInstanceRegistryList" class="instance-registry-list"></div>
            </section>
            <div id="effectRingEditorParking" class="effect-ring-editor-parking" hidden>
                <div id="presetRingTool" class="preset-ring-tool hidden">
                    <div class="preset-ring-head">
                        <div>
                            <div class="preset-ring-title">环形放置</div>
                            <div id="presetRingStatus" class="preset-ring-status">选择环形放置卡片后编辑</div>
                        </div>
                        <button id="btnPresetRingClose" class="btn icon" type="button" aria-label="收起">
                            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>
                        </button>
                    </div>
                    <div class="preset-ring-grid">
                        <label><span>数量</span><input id="presetRingCount" class="input" type="number" min="1" step="1" value="12"/></label>
                        <label><span>半径</span><input id="presetRingRadius" class="input" type="number" step="0.1" value="3"/></label>
                        <label><span>起角</span><input id="presetRingStartDeg" class="input" type="number" step="1" value="0"/></label>
                        <label v-if="composition"><span>总组</span><input id="presetRingGroupLabel" class="input" value="环形预设组"/></label>
                        <label v-else><span>名称</span><input id="presetRingGroupLabel" class="input" value="环形放置"/></label>
                    </div>
                    <div class="preset-ring-vector">
                        <span>圆心</span>
                        <input id="presetRingOriginX" class="input" type="number" step="0.1" value="0"/>
                        <input id="presetRingOriginY" class="input" type="number" step="0.1" value="0"/>
                        <input id="presetRingOriginZ" class="input" type="number" step="0.1" value="0"/>
                        <button id="btnPresetRingPickOrigin" class="btn" type="button">拾取</button>
                    </div>
                    <div class="preset-ring-vector">
                        <span>基准轴</span>
                        <input id="presetRingAxisX" class="input" type="number" step="0.1" value="0"/>
                        <input id="presetRingAxisY" class="input" type="number" step="0.1" value="0"/>
                        <input id="presetRingAxisZ" class="input" type="number" step="0.1" value="1"/>
                        <label class="chk preset-ring-inline"><input id="presetRingFaceCenter" type="checkbox" checked/><span>朝向圆心</span></label>
                    </div>
                    <div class="preset-ring-vector">
                        <span>偏移</span>
                        <input id="presetRingOffsetX" class="input" type="number" step="0.1" value="0"/>
                        <input id="presetRingOffsetY" class="input" type="number" step="0.1" value="0"/>
                        <input id="presetRingOffsetZ" class="input" type="number" step="0.1" value="0"/>
                        <label class="chk preset-ring-inline"><input id="presetRingReverse" type="checkbox"/><span>反向</span></label>
                    </div>
                    <div class="preset-ring-random">
                        <label class="chk preset-ring-random-toggle"><input id="presetRingRandomEnabled" type="checkbox"/><span>随机预设组</span></label>
                        <select id="presetRingRandomGroup" class="input" disabled></select>
                    </div>
                    <div id="presetRingSlots" class="preset-ring-slots"></div>
                    <div class="preset-ring-actions">
                        <button id="btnPresetRingSyncSlots" class="btn" type="button">同步槽位</button>
                    </div>
                </div>
            </div>
            <section id="rightKotlinPage" class="right-page right-kotlin-page" role="tabpanel"
                     aria-labelledby="btnRightKotlinTab">
                <div class="panel-tools kotlin-tools">
                    <span class="kotlin-tools-label">结尾</span>
                    <select id="selKotlinEnd" class="input kotlin-end">
                        <option value="builder">构建器结尾</option>
                        <option value="list">列表结尾</option>
                        <option value="clone">克隆列表结尾</option>
                    </select>
                </div>
                <pre id="kotlinOut" class="code code-highlight" aria-readonly="true"></pre>

                <div class="panel-actions">
                    <button id="btnCopyKotlin2" class="btn">复制</button>
                    <button id="btnExportKotlin2" class="btn primary">重新生成</button>
                    <button id="btnDownloadKotlin" class="btn">导出 Kotlin</button>
                </div>

                <div class="panel-footnote">
                    角度可切换为“度/弧度”，导出会按 Kotlin 接口要求转换（多数为 <code>x*PI</code>）。
                </div>
            </section>
        </aside>

        <button id="btnToggleKotlin" class="kotlin-toggle" type="button" title="折叠右侧面板" aria-label="切换右侧面板" :style="{ '--panel-toggle-icon': `url(${panelToggleIcon})` }">></button>
    </main>

    <div id="presetSaveMask" class="modal-mask hidden"></div>
    <div id="presetSaveModal" class="modal preset-save-modal hidden" role="dialog" aria-modal="true">
        <div class="modal-head">
            <div class="modal-title">保存预设</div>
            <button id="btnClosePresetSave" class="btn icon" aria-label="关闭">
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>
            </button>
        </div>
        <div class="modal-body preset-save-modal-body">
            <div class="preset-save-panel">
                <div class="preset-save-grid">
                    <label class="preset-field">
                        <span>名字</span>
                        <input id="presetNameInput" class="input" placeholder="未命名预设"/>
                    </label>
                    <label class="preset-field">
                        <span>分组</span>
                        <div class="preset-group-control">
                            <select id="presetGroupInput" class="input"></select>
                            <button id="btnPresetCreateGroup" class="btn icon preset-create-group-btn" type="button" title="新建分组" aria-label="新建分组">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M3.5 7.5h6.2l1.8 2h9v8.2a2.3 2.3 0 0 1-2.3 2.3H5.8a2.3 2.3 0 0 1-2.3-2.3Z"/>
                                    <path d="M3.5 7.5V6.2A2.2 2.2 0 0 1 5.7 4h4.4l1.7 1.8h5.9A2.3 2.3 0 0 1 20 8.1v1.4"/>
                                    <path d="M12 13v5m-2.5-2.5h5"/>
                                </svg>
                            </button>
                        </div>
                    </label>
                </div>
                <div class="preset-origin-panel">
                    <div class="preset-origin-label">保存原点</div>
                    <input id="presetOriginX" class="input" type="number" step="0.01" placeholder="x"/>
                    <input id="presetOriginY" class="input" type="number" step="0.01" placeholder="y"/>
                    <input id="presetOriginZ" class="input" type="number" step="0.01" placeholder="z"/>
                    <button id="btnPresetUseCurrentOrigin" class="btn icon preset-origin-icon-btn" type="button" title="使用当前中心" aria-label="使用当前中心">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <circle cx="12" cy="12" r="6"/>
                            <path d="M12 3v3m0 12v3M3 12h3m12 0h3"/>
                        </svg>
                    </button>
                    <button id="btnPresetPickOrigin" class="btn icon preset-origin-icon-btn" type="button" title="拾取保存原点" aria-label="拾取保存原点">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M12 21s6-5.6 6-11a6 6 0 0 0-12 0c0 5.4 6 11 6 11Z"/>
                            <circle cx="12" cy="10" r="2.2"/>
                        </svg>
                    </button>
                </div>
            </div>
        </div>
        <div class="modal-foot preset-save-modal-foot">
            <button id="btnCancelPresetSave" class="btn" type="button">取消</button>
            <span style="flex:1 1 auto;"></span>
            <button id="btnPresetSaveCurrent" class="btn primary" type="button">保存</button>
        </div>
    </div>

    <div id="modalMask" class="modal-mask hidden"></div>
    <div id="modal" class="modal hidden" role="dialog" aria-modal="true">
        <div class="modal-head">
            <div class="modal-title">添加元素</div>
            <input id="cardSearch" class="input" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-autocomplete="none" data-lpignore="true" data-form-type="other" placeholder="搜索元素：addCircle / rotateTo / Fourier ..."/>
            <button id="btnCloseModal" class="btn icon" aria-label="关闭"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg></button>
        </div>
        <div class="modal-body">
            <div id="modalModeTabs" class="modal-tabs" role="tablist" aria-label="添加模式">
                <button id="btnModalCardsTab" class="modal-tab active" type="button" role="tab" aria-selected="true">添加卡片</button>
                <button id="btnModalPresetsTab" class="modal-tab" type="button" role="tab" aria-selected="false">添加预设</button>
            </div>
            <div id="cardPicker" class="picker"></div>
        </div>
        <div class="modal-foot">
            <button id="btnCancelModal" class="btn">取消</button>
        </div>
    </div>

    <!-- 设置 -->
    <div id="settingsMask" class="modal-mask hidden"></div>
    <div id="settingsModal" class="modal hidden" role="dialog" aria-modal="true">
        <div class="modal-head">
            <div class="modal-title">设置</div>
            <button id="btnCloseSettings" class="btn icon" aria-label="关闭"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg></button>
        </div>
        <div class="modal-body">
            <div class="settings-layout">
                <div class="settings-panel">
                    <div class="settings-panel-title">数值</div>
                    <div class="settings-form">
                        <div class="settings-row">
                            <div class="settings-label">参数步长</div>
                            <input id="inpParamStep" class="input" type="number" value="0.1" step="0.01"
                                   min="0.000001"/>
                        </div>
                        <div class="settings-row">
                            <div class="settings-label">网格步长</div>
                            <input id="inpSnapStep" class="input" type="number" value="1" step="0.1" min="0.000001"
                                   title="吸附网格开启时生效"/>
                        </div>
                        <div class="settings-row">
                            <div class="settings-label">旋转吸附角度</div>
                            <input id="inpRotateSnapDeg" class="input" type="number" value="22.5" step="0.5" min="0.000001"
                                   title="旋转时按住 Shift 吸附到该角度"/>
                        </div>
                        <div class="settings-row">
                            <div class="settings-label">粒子大小</div>
                            <input id="inpPointSize" class="input" type="number" value="0.5" step="0.01" min="0.001"
                                   max="5"/>
                        </div>
                        <div class="settings-row">
                            <div class="settings-label">偏移预览上限</div>
                            <input id="inpOffsetPreviewLimit" class="input" type="number" value="-1" step="1" min="-1"
                                   title="0 禁用预览，-1 不限制"/>
                        </div>
                    </div>
                </div>
                <div class="settings-panel">
                    <div class="settings-panel-title">显示</div>
                    <div class="settings-form">
                        <div class="settings-row">
                            <div class="settings-label">主题</div>
                            <select id="themeSelect" class="input theme-select" data-custom-select title="Alt+[ / Alt+] 切换">
                                <option v-for="theme in THEME_OPTIONS" :key="theme.id" :value="theme.id">{{ theme.label }}</option>
                            </select>
                        </div>
                        <div class="settings-row glass-pref-row">
                            <div class="settings-label">玻璃模糊度</div>
                            <div class="glass-pref-field">
                                <input type="range" data-glass-pref="blur" aria-label="玻璃模糊度"/>
                                <span class="glass-pref-value" data-glass-pref-value="blur"></span>
                            </div>
                        </div>
                        <div class="settings-row glass-pref-row">
                            <div class="settings-label">玻璃磨砂度</div>
                            <div class="glass-pref-field">
                                <input type="range" data-glass-pref="frost" aria-label="玻璃磨砂度"/>
                                <span class="glass-pref-value" data-glass-pref-value="frost"></span>
                            </div>
                        </div>
                        <div class="settings-toggles">
                            <label class="chk settings-toggle">
                                <input id="chkAxes" type="checkbox" checked/>
                                <span>显示坐标轴</span>
                            </label>
                            <label class="chk settings-toggle">
                                <input id="chkGrid" type="checkbox" checked/>
                                <span>显示网格</span>
                            </label>
                            <label class="chk settings-toggle">
                                <input id="chkRealtimeKotlin" type="checkbox"/>
                                <span>实时更新 Kotlin</span>
                            </label>
                            <label class="chk settings-toggle">
                                <input id="chkAutoSelectCompleteGroups" type="checkbox"/>
                                <span>全选组内卡片时自动选择组</span>
                            </label>
                        </div>
                    </div>
                </div>
                <div class="settings-panel">
                    <div class="settings-panel-title">预览</div>
                    <div class="settings-form">
                        <label class="chk settings-toggle">
                            <input id="chkPointPickPreview" type="checkbox" checked/>
                            <span>点拾取效果预览</span>
                        </label>
                    </div>
                </div>
                <div class="settings-panel settings-panel-wide">
                    <div class="settings-panel-title">快捷键</div>
                    <div class="settings-form">
                        <div class="settings-row">
                            <div class="settings-label">网格吸附快捷键</div>
                            <label class="chk settings-toggle">
                                <input id="chkSnapGridKeyToggleMode" type="checkbox"/>
                                <span>切换模式（单点切换）</span>
                            </label>
                        </div>
                        <div class="settings-row">
                            <div class="settings-label">粒子吸附快捷键</div>
                            <label class="chk settings-toggle">
                                <input id="chkSnapParticleKeyToggleMode" type="checkbox"/>
                                <span>切换模式（单点切换）</span>
                            </label>
                        </div>
                        <div class="settings-actions">
                            <button id="btnOpenHotkeys" class="btn primary">打开快捷键设置</button>
                            <div class="settings-note">未启用切换模式时，长按会临时切换吸附状态。</div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <div class="modal-foot" style="display:flex; gap:8px; align-items:center;">
            <button id="btnHotkeysExport" class="btn">导出设置</button>
            <button id="btnHotkeysImport" class="btn">导入设置</button>
            <input id="fileHotkeys" type="file" accept="application/json" hidden/>
            <span style="flex:1 1 auto;"></span>
        </div>
    </div>

    <!-- 快捷键设置（二级菜单） -->
    <div id="hkMask" class="modal-mask hidden"></div>
    <div id="hkModal" class="modal hidden" role="dialog" aria-modal="true">
        <div class="modal-head">
            <div class="modal-title">快捷键设置</div>
            <input id="hkSearch" class="input" placeholder="搜索快捷键：撤销 / 添加元素 / addCircle ..."/>
            <button id="btnCloseHotkeys" class="btn icon" aria-label="关闭"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg></button>
        </div>
        <div class="modal-body">
            <div id="hkHint" style="margin:0 0 10px; opacity:.8; font-size:12px;">点击“设置”后按下你想要的按键（Esc
                取消，Backspace 清空）。
            </div>
            <div id="hkList" class="hk-list"></div>
        </div>
        <div class="modal-foot" style="display:flex; gap:8px; align-items:center;">
            <button id="btnHotkeysReset" class="btn">恢复默认</button>
            <span style="flex:1 1 auto;"></span>
            <button id="btnCloseHotkeys2" class="btn primary">关闭</button>
        </div>
    </div>

</div>
</template>

<style>
body.composition-no-kotlin #btnRightKotlinTab,
body.composition-no-kotlin #rightKotlinPage {
    display: none !important;
}
</style>

<style scoped>
.workspace-editor-toolbar {
    height: auto;
    min-height: var(--topbar-h);
    flex: 0 0 auto;
    flex-wrap: wrap;
    padding-block: 6px;
    gap: 6px 12px;
}

.workspace-editor-toolbar > :is(.workspace-editor-identity, .workspace-editor-actions) {
    min-width: 0;
    max-width: 100%;
}

.workspace-editor-identity .brand {
    min-width: 0;
}

.brand-sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.workspace-editor-toolbar .btn,
.workspace-editor-title {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
}

.workspace-editor-title {
    justify-content: flex-start;
    min-width: 0;
}

.workspace-editor-title > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.editor-back {
    flex: 0 0 auto;
    white-space: nowrap;
}

.editor-back .shared-icon {
    transform: rotate(180deg);
}

.menu-chevron {
    width: 12px;
    height: 12px;
    flex-basis: 12px;
    transform: rotate(90deg);
}

.points-tools {
    min-width: 0;
    max-width: 100%;
    scrollbar-width: thin;
}

/* The layout controller replaces the text, so the icon belongs to the button itself. */
#btnToggleKotlin {
    display: grid;
    place-items: center;
    font-size: 0;
}

#btnToggleKotlin::before {
    content: '';
    width: 16px;
    height: 16px;
    background: currentColor;
    mask: var(--panel-toggle-icon) center / contain no-repeat;
}

.layout.kotlin-hidden #btnToggleKotlin::before {
    transform: rotate(180deg);
}

@media (max-width: 520px) {
    .workspace-editor-identity {
        flex-wrap: wrap;
    }

    .workspace-editor-toolbar .proj-name {
        max-width: 100%;
        min-width: 0;
    }

    .workspace-editor-toolbar .proj-input {
        min-width: 0;
        max-width: 100%;
    }
}
</style>
