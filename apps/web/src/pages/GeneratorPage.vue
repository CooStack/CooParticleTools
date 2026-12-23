<template>
  <div
    v-if="projectReady"
    class="generator-page"
    :data-skybox-off="project.settings.showSkybox === false || undefined"
    :data-path-workspace="pathWorkspace || undefined"
    :data-theme="appTheme"
    :data-managed-workspace="managedWorkspace || undefined"
  >
    <header class="generator-topbar workspace-editor-toolbar">
      <div class="generator-brand workspace-editor-identity">
        <RouterLink v-if="!managedWorkspace" class="btn small icon-tool" :to="{ name: 'workbench' }" aria-label="返回项目" title="返回项目"><SharedIcon name="coo-back" /></RouterLink>
        <div>
          <span v-if="!managedWorkspace" class="generator-context-label"><SharedIcon class="project-icon" name="coo-generator" /> 发射器工作台</span>
          <h1 class="workspace-editor-title" :title="project.name">{{ managedWorkspace ? '发射器' : project.name }}</h1>
        </div>
      </div>
      <nav class="generator-page-modes" aria-label="工作台视图">
        <button type="button" class="btn small" :class="{ primary: project.pageMode === 'editor' }" :aria-pressed="project.pageMode === 'editor'" @click="project.pageMode = 'editor'"><SharedIcon name="panels-top-left" />编辑</button>
        <button type="button" class="btn small" :class="{ primary: project.pageMode === 'code' }" :aria-pressed="project.pageMode === 'code'" @click="project.pageMode = 'code'"><SharedIcon name="file-code" />Kotlin</button>
      </nav>
      <div class="generator-actions workspace-editor-actions">
        <button type="button" class="btn small icon-tool" aria-label="撤销" title="撤销" @click="undoProject"><SharedIcon name="coo-undo" /></button>
        <button type="button" class="btn small icon-tool" aria-label="重做" title="重做" @click="redoProject"><SharedIcon name="coo-redo" /></button>
        <button
          type="button" class="btn small icon-tool" aria-label="设置" :aria-expanded="settingsOpen"
          :class="{ primary: settingsOpen }"
          :title="`设置（${formatHotkey(project.settings.hotkeys?.toggleSettings)}）`"
          @click="toggleGeneratorSettings"
        ><SharedIcon name="settings-2" /></button>
      </div>
      <WorkspaceLayoutControls ref="layoutControls" :editor-visible="project.pageMode === 'editor'" :inspector-title="inspectorTitle" />
    </header>

    <main
      v-show="project.pageMode === 'editor'"
      class="generator-workspace"
      :style="workspaceStyle"
    >
      <GeneratorDockPane class="generator-dock generator-left" title="浏览">
        <nav class="generator-browser" aria-label="发射器工作区">
          <div v-for="group in leftTabGroups" :key="group.id" class="generator-browser-group">
            <h2>{{ group.label }}</h2>
            <button v-for="tab in group.tabs" :key="tab.id" type="button" class="generator-browser-item"
              :aria-current="activeWorkspace === tab.id ? 'true' : undefined" @click="selectGeneratorTab(tab.id)">
              <SharedIcon :name="tab.icon" />
              <span>{{ tab.label }}</span>
              <span v-if="workspaceCounts[tab.id] !== undefined" class="generator-browser-count" aria-hidden="true">{{ workspaceCounts[tab.id] }}</span>
            </button>
          </div>
        </nav>
        <div :key="activeWorkspace" :data-dock-tab="`left-${activeWorkspace}`" class="emitter-dock-tab generator-browser-context">
        <section v-if="['emitters', 'paths'].includes(activeWorkspace)" class="emitter-objects" aria-labelledby="emitter-objects-title">
          <header class="emitter-objects-header">
            <div class="emitter-objects-title">
              <h2 id="emitter-objects-title">对象</h2>
              <span class="generator-browser-count">{{ project.emitters.length }}</span>
            </div>
            <button v-if="!pathWorkspace" type="button" class="btn small icon-tool" title="增加发射器" aria-label="增加发射器" @click="addEmitter"><SharedIcon name="plus" /></button>
          </header>
          <div class="emitter-list">
            <article
              v-for="(card, index) in project.emitters"
              :key="card.id"
              class="emitter-list-card"
              :class="{ selected: card.id === project.selectedEmitterId, disabled: !card.enabled }"
              @click="selectPathEmitter(card.id)"
            >
              <div class="card-main">
                <button type="button" class="icon-btn emitter-toggle" :aria-label="`启用 ${card.name}`" :title="card.enabled ? '停用发射器' : '启用发射器'" :aria-pressed="card.enabled" @click.stop="card.enabled = !card.enabled"><SharedIcon name="coo-power" /></button>
                <div>
                  <input v-model="card.name" class="plain-input" aria-label="发射器名称" :title="card.name" @focus="card.id !== project.selectedEmitterId && selectPathEmitter(card.id)" @click.stop />
                  <div class="sub emitter-card-meta">
                    <span>{{ emitterTypeLabel(card.emitter.type) }}</span>
                    <span v-if="card.displayEmission.enabled" class="chip">展示</span>
                    <span v-else-if="usesGpu(card)" class="chip">GPU</span>
                    <span v-if="!usesGpu(card) && duplicateEmitterSignCount(card)" class="duplicate-sign-badge">sign 重复</span>
                  </div>
                </div>
                <button class="icon-btn emitter-solo" :class="{ primary: soloEmitterId === card.id }" :aria-pressed="soloEmitterId === card.id"
                  :aria-label="`仅预览此发射器：${card.name}`" title="仅预览此发射器" @click.stop="soloEmitter(card)"><SharedIcon name="coo-eye" /></button>
              </div>
              <Transition name="emitter-tools" @before-leave="el => el.inert = true">
                <div v-if="!pathWorkspace && card.id === project.selectedEmitterId" class="emitter-tools">
                  <div class="row-actions">
                    <button class="icon-btn emitter-move-up" aria-label="上移" title="上移" :disabled="index === 0" @click.stop="moveEmitter(index, -1)"><SharedIcon name="coo-arrow-up" /></button>
                    <button class="icon-btn emitter-move-down" aria-label="下移" title="下移" :disabled="index === project.emitters.length - 1" @click.stop="moveEmitter(index, 1)"><SharedIcon name="coo-arrow-down" /></button>
                    <button class="icon-btn" aria-label="复制发射器" title="复制发射器" @click.stop="cloneEmitter(card)"><SharedIcon name="copy" /></button>
                    <button class="icon-btn" aria-label="删除发射器" title="删除发射器" :disabled="project.emitters.length <= 1" @click.stop="removeEmitter(card.id)"><SharedIcon name="trash" /></button>
                  </div>
                </div>
              </Transition>
            </article>
            <section v-if="pathWorkspace && selectedEmitter" class="path-tree" tabindex="0" aria-label="路径锚点" @keydown="anchorShortcut">
              <header class="anchor-list-header">
                  <strong>锚点 <span class="sub">{{ editablePath.points.length }}</span></strong>
                <div class="anchor-list-actions">
                  <button class="btn small icon-tool" aria-label="添加锚点" :title="anchorAddShortcut ? `添加锚点（${anchorAddShortcut === 'KeyA' ? 'A' : anchorAddShortcut}）` : '添加锚点（快捷键冲突）'" :disabled="editablePath.points.length >= 16" @click="addPathAnchor"><SharedIcon name="plus" /></button>
                  <button class="btn small icon-tool" aria-label="删除锚点" title="删除选中锚点（至少保留两个）" :disabled="!canDeletePathAnchors" @click="deletePathAnchors"><SharedIcon name="minus" /></button>
                </div>
              </header>
              <button v-for="(_, index) in editablePath.points" :key="index" class="tree-point-row" :class="{ selected: selectedPathIndices.includes(index) }" :aria-pressed="selectedPathIndices.includes(index)" @click="selectPathAnchor(index, $event)"><SharedIcon name="circle-dot" /><span>锚点 {{ index + 1 }}</span></button>
            </section>
          </div>
        </section>

        <section
          v-else-if="activeWorkspace === 'queues'"
          class="left-block path-command-panel"
          :class="{ 'path-command-panel-disabled': selectedPathTargetsAll }"
          :inert="selectedPathTargetsAll || undefined"
          :aria-disabled="selectedPathTargetsAll ? 'true' : undefined"
        >
          <div class="panel-title-row compact">
            <span class="block-title">CPU 粒子处理力</span>
            <button class="btn small" @click="addQueue">增加一个处理力</button>
          </div>
          <div v-if="selectedEmitter?.path.enabled" class="compatibility-note" role="status">
            {{ selectedPathTargetsAll ? '路径作用于所有粒子，原处理力配置已保留。' : '路径仅停用目标 Sign 的冲突命令，其他粒子的处理力仍可编辑。' }}
          </div>
          <button
            v-for="queue in project.commandQueues"
            :key="queue.id"
            type="button" class="queue-card tree-path-row"
            :class="{ selected: queue.id === project.selectedQueueId }"
            :aria-pressed="queue.id === project.selectedQueueId"
            @click="project.selectedQueueId = queue.id; layoutControls?.inspect()"
          >
            <strong>{{ queue.name }}</strong>
            <span class="sub">标记：{{ queue.signs.length ? queue.signs.join(', ') : '全部' }}</span>
          </button>
        </section>

        <section
          v-else-if="activeWorkspace === 'force_commands'"
          class="left-block path-command-panel"
          :class="{ 'path-command-panel-disabled': selectedPathTargetsAll }"
          :inert="selectedPathTargetsAll || undefined"
          :aria-disabled="selectedPathTargetsAll ? 'true' : undefined"
        >
          <div class="panel-title-row compact">
            <span class="block-title">GPU 粒子处理力</span>
            <button class="btn small" :disabled="enabledCParticleForceCount >= cparticleForceLimit" @click="addForceCommandFromSidebar">增加一个处理力</button>
          </div>
          <div v-if="selectedEmitter?.path.enabled" class="compatibility-note" role="status">
            {{ selectedPathTargetsAll ? '路径作用于所有粒子，原处理力配置已保留。' : '路径仅停用目标 Sign 的冲突命令，其他粒子的处理力仍可编辑。' }}
          </div>
          <div class="sub">{{ enabledCParticleForceCount }} / {{ cparticleForceLimit }}</div>
          <div v-if="!project.forceCommands.length" class="empty-state">当前没有 GPU 粒子处理力。</div>
          <button v-for="command in project.forceCommands" :key="command.id" type="button" class="tree-path-row" :aria-pressed="activeForceCommandId === command.id" :class="{ 'tree-point-row--active': activeForceCommandId === command.id }" @click="selectedForceCommandId = command.id; layoutControls?.inspect()">{{ command.label || command.force.type }}</button>
        </section>

        <section v-else-if="activeWorkspace === 'resources'" class="left-block">
          <div class="panel-title-row compact">
            <span class="block-title">Force 资源声明</span>
            <button class="btn small" type="button" @click="addForceResourceFromSidebar">增加资源</button>
          </div>
          <div class="sub">Texture：{{ textureForceResourceCount }}</div>
          <div class="sub">FluidFlow：{{ fluidForceResourceCount }}</div>
          <div class="compatibility-note">Texture 上传用于 Web 预览；Kotlin 根据 ResourceLocation 绑定资源包纹理。</div>
          <div class="compatibility-note">Texture 使用 CParticleTextureResource 的默认资源包绑定，不填写 OpenGL texture id。FluidFlow 仍需客户端注册 CParticleForceResourceBinding。</div>
          <div v-if="!project.forceResources.length" class="empty-state">暂无 Force 资源。</div>
        </section>

        <section v-else-if="activeWorkspace === 'cparticle_masks'" class="left-block">
          <div class="panel-title-row compact">
            <span class="block-title">CParticle 标记与掩码</span>
            <div class="inline-actions">
              <button class="btn small" type="button" @click="addCParticleSignFromSidebar">增加一个 sign</button>
              <button class="btn small" type="button" :disabled="nextCParticleCommandMaskValue === null" @click="addCParticleCommandMaskFromSidebar">增加一个 commandMask</button>
            </div>
          </div>
          <div class="compatibility-note">
            sign 是用户定义的逻辑标签，例如火焰、烟雾或碎片；commandMask 是粒子参与 Command 类别的 32-bit 位掩码。
          </div>
          <div class="sub">sign：{{ project.signs.length }}</div>
          <div class="sub">commandMask：{{ project.commandMasks.length }}</div>
        </section>

        <section v-else-if="activeWorkspace === 'death'" class="left-block death-event-tree">
          <strong>重生阶段</strong>
          <article class="death-event-node death-event-node--root">
            <strong>根粒子</strong>
            <span class="sub">respawnCount = 0</span>
          </article>
          <article v-for="(stage, index) in project.deathRespawn.stages" :key="stage.id" class="death-event-node">
            <strong>阶段 {{ index + 1 }}</strong>
            <span class="sub">父 respawnCount = {{ index }} · {{ stage.successors.length }} 个同次后继</span>
          </article>
          <div v-if="!project.deathRespawn.enabled" class="compatibility-note">当前未启用新死亡事件配置，项目继续使用旧死亡行为兼容路径。</div>
          <div v-else class="compatibility-note">阶段不足、无匹配后继或达到代数上限时结束，不循环。</div>
        </section>
        </div>

      </GeneratorDockPane>

      <div class="panel-resizer panel-resizer--objects" role="separator" tabindex="0" aria-label="调整对象区宽度" aria-orientation="vertical"
        @pointerdown="startPanelResize('objects', $event)" @keydown="resizePanelWithKey('objects', $event)"></div>

      <GeneratorDockPane class="generator-dock generator-preview" title="3D 视口">
        <template #toolbar>
        <div class="preview-title viewport-island viewport-tool-surface">
          <div class="preview-chips">
            <button class="btn small icon-tool" title="重播" aria-label="重播" @click="restartPreview"><SharedIcon name="repeat" /></button>
            <label class="preview-rate"><span>Tick/秒</span><NumericInput v-model="project.ticksPerSecond" :min="1" :max="200" :step="1" integer aria-label="预览 Tick/秒" /></label>
            <button class="btn small icon-tool" title="重置镜头" aria-label="重置镜头" @click="previewCanvasRef?.resetCamera()"><SharedIcon name="coo-reset-camera" /></button>
            <button v-if="pathWorkspace" class="btn small icon-tool" title="聚焦路径" aria-label="聚焦路径" @click="pathViewport?.focus()"><SharedIcon name="coo-focus" /></button>
            <button v-else class="btn small icon-tool" title="对齐画面" aria-label="对齐画面" @click="previewCanvasRef?.alignCameraToPoints()"><SharedIcon name="coo-focus" /></button>
            <button class="btn small icon-tool" title="清理粒子（C）" aria-label="清理粒子" @click="clearPreviewParticles"><SharedIcon name="coo-clear" /></button>
            <button class="btn small icon-tool" title="全屏" aria-label="全屏" @click="previewCanvasRef?.toggleFullscreen()"><SharedIcon name="maximize" /></button>
          </div>
        </div>
        <div v-if="pathWorkspace" class="path-toolbar viewport-island viewport-tool-surface">
          <label class="check-row"><input v-model="pathVisible" type="checkbox" />辅助线</label>
          <label class="field"><span>约束</span><CustomSelect v-model="pathAxis" class="input" aria-label="路径轴约束"><option value="">视图平面</option><option value="X">X</option><option value="Y">Y</option><option value="Z">Z</option></CustomSelect></label>
          <label class="check-row"><input v-model="pathSnap" type="checkbox" />吸附</label>
          <NumericInput v-model="pathSnapStep" :min="0.001" :step="0.05" aria-label="空间吸附步长" />
          <label class="path-reference"><span>{{ emitterMotionWorkspace ? '参考 Tick' : '参考年龄 Tick' }}</span><NumericInput v-model="pathReferenceAge" :min="0" :step="1" aria-label="路径参考年龄 Tick" /></label>
        </div>
        </template>
        <PreviewCanvas
          ref="previewCanvasRef"
          class="generator-canvas"
          :bare="true"
          :points="previewPoints"
          :collision-blocks="project.previewCollisionBlocks"
          :show-grid="project.settings.showGrid"
          :show-axes="project.settings.showAxes"
          :show-skybox="project.settings.showSkybox !== false"
          :point-size="project.settings.pointSize"
          :interpolation-ms="previewInterpolationMs"
          @fps="fpsText = formatFps($event)"
          @ready="attachPreviewViewport"
        />
        <div class="preview-footer">
          <div v-if="pathWorkspace || waitingForEmission || activeSoloEmitter" class="viewport-tool-surface preview-context">
            <span v-if="pathWorkspace">{{ emitterMotionWorkspace ? '发射源运动 · 仅 Web 预览' : '粒子路径 · 粒子的运动轨迹' }}</span>
            <span v-if="waitingForEmission" role="status">等待首次发射 · Tick {{ firstEmissionTick }}</span>
            <div v-if="activeSoloEmitter" class="preview-solo">
              <span :title="activeSoloEmitter.name">仅预览 {{ activeSoloEmitter.name }}</span>
              <button type="button" class="btn small" @click="soloEmitterId = ''">恢复全部</button>
            </div>
          </div>
          <div v-if="previewErrors.length && !hasVisibleAutocomplete" class="preview-error-overlay" role="status">
            <strong>配置错误</strong>
            <ul>
              <li v-for="item in previewErrors" :key="item.key || item.message">{{ item.message }}</li>
            </ul>
          </div>
          <div v-if="previewWarnings.length && !hasVisibleAutocomplete" class="preview-warning-overlay" role="status">
            <strong>预览提示</strong>
            <ul>
              <li v-for="item in previewWarnings" :key="item.key || item.message">{{ item.message }}</li>
            </ul>
          </div>
          <div class="preview-stats viewport-tool-surface" role="group" aria-label="预览统计">
            <span class="preview-stat" data-stat="particles">粒子 {{ previewPoints.length }}</span>
            <span class="preview-stat" data-stat="fps">{{ fpsText }} FPS</span>
          </div>
          <GeneratorPreviewTimeline :tick="previewTick" :max-tick="previewTimelineMax" :first-emission="firstEmissionTick"
            :playing="project.playing" @toggle="togglePreviewPlayback" @step="seekPreview(previewTick + 1)" @seek="seekPreview" />
        </div>
      </GeneratorDockPane>

      <div class="panel-resizer panel-resizer--width" role="separator" tabindex="0" aria-label="调整编辑区宽度" aria-orientation="vertical"
        @pointerdown="startPanelResize('width', $event)" @keydown="resizePanelWithKey('width', $event)"></div>

      <GeneratorDockPane class="generator-dock generator-right" :title="inspectorTitle">
        <section v-if="pathWorkspace" class="generator-path-window" :aria-label="pathWorkspaceTitle">
          <nav class="path-workspace-switch" aria-label="路径类型">
            <button type="button" class="btn small" :class="{ primary: !emitterMotionWorkspace }" :aria-pressed="!emitterMotionWorkspace"
              @click="switchPathWorkspace(false)">粒子路径</button>
            <button type="button" class="btn small" :class="{ primary: emitterMotionWorkspace }" :aria-pressed="emitterMotionWorkspace"
              @click="switchPathWorkspace(true)">发射器运动预览</button>
          </nav>
          <GeneratorPathInspector v-if="selectedEmitter" :key="`${selectedEmitter.id}:${emitterMotionWorkspace}`"
            :emitter-motion="emitterMotionWorkspace" :project="project" :card="emitterMotionWorkspace ? motionInspectorCard : selectedEmitter"
            :selection="pathSelection" :draft="pathDraft" :panel="pathPanel" :add-shortcut="anchorAddShortcut"
            @add-point="addPathAnchor" @commit="commitPath" @replace="replacePath" @bind="commitPathBinding" @draft="updatePathDraft" @cancel="cancelPathDraft"
            @select="pathSelection = $event" @preview="pathCandidate = $event" @panel="pathPanel = $event" />
        </section>
        <template v-else>
        <p v-if="selectedEmitter?.path.enabled && ['queues', 'force_commands'].includes(project.leftTab)" class="compatibility-note" role="status">{{ selectedPathTargetsAll ? '路径作用于所有粒子，原处理力配置已保留。' : '路径仅停用目标 Sign 的冲突命令，其他粒子的处理力仍可编辑。' }}</p>
        <div v-inspector-reveal="`${activeWorkspace}:${selectedQueue?.id}:${activeForceCommandId}`" class="emitter-inspector-stack" :inert="selectedPathTargetsAll && ['queues', 'force_commands'].includes(project.leftTab)" :class="{ 'path-commands-disabled': selectedPathTargetsAll && ['queues', 'force_commands'].includes(project.leftTab) }">
        <template v-if="project.leftTab === 'queues' && selectedQueue">
          <div class="panel-title-row">
            <strong>CPU 粒子处理力</strong>
            <div class="inline-actions">
              <span class="chip">{{ selectedQueue.name }}</span>
              <button class="btn small danger" :disabled="project.commandQueues.length <= 1" @click="removeQueue(selectedQueue.id)">删除队列</button>
            </div>
          </div>
          <label class="field"><span>队列名称</span><input v-model="selectedQueue.name" class="input" type="text" /></label>
          <label class="field"><span>标记列表</span><input class="input" type="text" :value="selectedQueue.signs.join(', ')" placeholder="例如：0, 1, 2；留空表示全部" @input="updateQueueSigns($event.target.value)" /></label>
          <section class="editor-section">
            <div class="panel-title-row compact">
              <span class="section-title">处理力</span>
              <button class="btn small primary" @click="addQueueCommandToSelected">增加一个处理力</button>
            </div>
            <div v-if="!selectedQueue.commands.length" class="empty-state">当前队列没有命令。</div>
            <article v-for="(command, index) in selectedQueue.commands" :key="command.id" class="command-card">
              <div class="panel-title-row compact">
                <label class="check-row"><input v-model="command.enabled" type="checkbox" :disabled="!command.enabled && isPathCommandLocked(command.id)" />全局启用</label>
                <small v-if="scopedPathCommands(command.id).length">路径作用范围：{{ scopedPathCommands(command.id).map(c => c.name).join('、') }}。全局启用后仍保留局部停用设置。</small>
                <button class="icon-btn" title="删除队列命令" aria-label="删除队列命令" @click="removeQueueCommand(selectedQueue, command.id)"><SharedIcon name="trash" /></button>
              </div>
              <div class="grid3">
                <label class="field"><span>名称</span><input v-model="command.label" class="input" type="text" /></label>
                <label class="field"><span>执行 Tick</span><NumericInput v-model="command.tick" :min="0" :step="1" integer /></label>
                <label class="field"><span>类型</span><CustomSelect v-model="command.type" class="input" @change="syncCommandType(command)"><option v-for="item in commandTypeOptions" :key="item.id" :value="item.id">{{ item.label }}</option></CustomSelect></label>
              </div>
              <div v-if="commandParamFields(command).length" class="command-param-grid">
                <label v-for="field in commandParamFields(command)" :key="field.key" class="mini-field">
                  <span>{{ field.label }}</span>
                  <CustomSelect v-if="field.type === 'select'" v-model="command.params[field.key]" class="input">
                    <option v-for="option in field.options" :key="option.value" :value="option.value">{{ option.label }}</option>
                  </CustomSelect>
                  <CustomSelect
                    v-else-if="field.type === 'boolean'"
                    class="input"
                    :value="String(command.params[field.key])"
                    @update:model-value="command.params[field.key] = $event === 'true'"
                  >
                    <option value="true">开启</option>
                    <option value="false">关闭</option>
                  </CustomSelect>
                  <NumericInput
                    v-else
                    v-model="command.params[field.key]"
                    :step="field.step || '0.01'"
                    :min="field.min"
                    :max="field.max"
                  />
                </label>
              </div>
            </article>
          </section>
        </template>

        <CParticleForceEditor v-else-if="project.leftTab === 'force_commands'" :project="project" :selected-id="activeForceCommandId" />

        <CParticleResourceEditor v-else-if="project.leftTab === 'resources'" :project="project" @preview-change="restartPreviewPreservingPlayback" />

        <CParticleMaskEditor v-else-if="project.leftTab === 'cparticle_masks'" :project="project" />

        <template v-else-if="project.leftTab === 'death'">
          <GeneratorDeathRespawnEditor :project="project" :field-component="BindableField" :color-component="BindableColorVector" />
        </template>
        <template v-else-if="project.leftTab === 'project'">
          <div class="panel-title-row">
            <strong>项目设置</strong>
            <button class="btn small" type="button" @click="selectGeneratorTab('tick')">变量与常量</button>
          </div>
          <CollapsibleCard title="项目与父级发射计划">
            <label class="field"><span>类名</span><input v-model="project.kotlin.className" class="input" type="text" /></label>
            <label class="field"><span>包名</span><input v-model="project.kotlin.packageName" class="input" type="text" /></label>
            <label class="field"><span>预览 Tick</span><NumericInput v-model="project.previewTicks" :min="1" :max="2000" :step="1" integer /></label>
            <label class="field"><span>映射</span><CustomSelect v-model="project.kotlin.mapping" class="input"><option value="yarn">Yarn (Fabric)</option><option value="mojmap">Mojang / Mojmap</option></CustomSelect></label>
            <label class="field"><span>发射器运行模式</span><CustomSelect v-model="project.rootLifecycle.mode" class="input" @change="restartPreviewAfterRootLifecycleChange"><option value="once">只运行一次</option><option value="interval">持续运行</option><option value="interval_n_tick">按总 Tick 运行</option></CustomSelect></label>
            <div class="grid2">
              <label class="field"><span>发射间隔 Tick</span><NumericInput v-model="project.rootLifecycle.intervalTick" :min="1" :step="1" integer /></label>
              <label class="field"><span>运行时长 Tick</span><NumericInput v-model="project.rootLifecycle.maxTick" :min="1" :step="1" integer /></label>
            </div>
          </CollapsibleCard>
          <CollapsibleCard title="粒子空间">
            <label class="field"><span>项目粒子模式</span>
              <CustomSelect class="input" :model-value="project.sharedGpuSpace.enabled ? 'local' : 'standard'" @update:model-value="project.sharedGpuSpace.enabled = $event === 'local'">
                <option value="standard">常规（各发射卡独立）</option>
                <option value="local">纯 GPU · 共享局部空间</option>
              </CustomSelect>
            </label>
            <template v-if="project.sharedGpuSpace.enabled">
              <div class="field"><span>初始世界偏移</span><VectorInput :model-value="formatGeneratorVectorValue('Vec3', project.sharedGpuSpace.translation)" @commit="updateSharedGpuVector('translation', $event)" /></div>
              <div class="field"><span>初始旋转 (°)</span><VectorInput :model-value="formatGeneratorVectorValue('Vec3', project.sharedGpuSpace.rotation)" @commit="updateSharedGpuVector('rotation', $event)" /></div>
              <label class="field"><span>初始等比缩放</span><NumericInput :model-value="project.sharedGpuSpace.scale" :min="0.000001" :max="1000000" :step="0.01" @commit="project.sharedGpuSpace.scale = Number($event) || 1" /></label>
              <p v-for="problem in gpuSpaceErrors" :key="problem" class="compatibility-note" role="status">{{ problem }}</p>
            </template>
          </CollapsibleCard>
          <CollapsibleCard title="发射器运动插值（项目共用）">
            <label class="check-row"><input v-model="project.interpolator.enabled" type="checkbox" />启用插值补偿</label>
            <label class="field"><span>插值点数 / 单位距离</span><NumericInput v-model="project.interpolator.refiner" :min="0.001" :step="0.1" aria-label="插值点数 / 单位距离" /></label>
          </CollapsibleCard>
        </template>
        <template v-else-if="project.leftTab === 'tick'">
          <TickActionEditor :model-value="project.doTick.actions" @update:model-value="setTickActions" :variables="project.parameters.variables" :constants="project.parameters.constants"
            :allow-transform="project.sharedGpuSpace.enabled" :has-emitter-path="project.emitters.some(card => card.previewMotion?.enabled)" emitter>
            <template #symbols>
          <section class="editor-section">
            <div class="panel-title-row compact">
              <span class="section-title">变量</span>
              <button class="btn small primary" type="button" @click="addProjectVariable">增加变量</button>
            </div>
            <div v-if="!project.parameters.variables.length" class="empty-state">暂无 @CodecField 变量。</div>
            <div v-for="item in project.parameters.variables" :key="item.id" class="parameter-editor">
              <div class="parameter-editor-head">
                <label class="field parameter-name-field"><span>变量名</span><input :value="item.name" class="input" type="text" placeholder="变量名" @input="updateParameterName(item, $event)" /></label>
                <button class="btn small danger parameter-delete" type="button" @click="removeProjectVariable(item.id)">删除变量</button>
              </div>
              <div class="parameter-field-grid">
                <label class="field">
                  <span>类型</span>
                  <CustomSelect v-model="item.type" class="input" @update:model-value="syncParameterType(item)">
                    <option v-for="type in generatorValueTypes" :key="type" :value="type">{{ type }}</option>
                  </CustomSelect>
                </label>
                <GeneratorParameterValueEditor :item="item" label="默认值" />
              </div>
              <label class="check-row parameter-codec"><input v-model="item.codec" type="checkbox" />生成 @CodecField</label>
              <details v-if="isNumericVariable(item)" class="variable-automation">
                <summary>
                  <span>变量变化</span>
                  <label class="check-row" @click.stop><input v-model="item.automation.enabled" type="checkbox" />启用</label>
                </summary>
                <div v-if="item.automation.enabled" class="variable-automation-body">
                  <div class="grid2">
                    <label class="field"><span>自变量</span><CustomSelect v-model="item.automation.source" class="input"><option value="lifecycle">Emitter 生命周期</option><option value="variable">指定变量</option></CustomSelect></label>
                    <label v-if="item.automation.source === 'variable'" class="field"><span>来源变量</span><CustomSelect v-model="item.automation.sourceVariable" class="input"><option value="">请选择</option><option v-for="source in automationSourceVariables(item)" :key="source.name" :value="source.name">{{ source.name }}</option></CustomSelect></label>
                  </div>
                  <div v-if="item.automation.source === 'variable'" class="grid2">
                    <label class="field"><span>来源最小值</span><NumericInput v-model="item.automation.sourceMin" /></label>
                    <label class="field"><span>来源最大值</span><NumericInput v-model="item.automation.sourceMax" /></label>
                  </div>
                  <div class="grid2">
                    <label class="field"><span>变量最小值</span><NumericInput v-model="item.automation.targetMin" /></label>
                    <label class="field"><span>变量最大值</span><NumericInput v-model="item.automation.targetMax" /></label>
                  </div>
                  <LifecycleCurveEditor title="Progress 采样" :curve="item.automation.curve" :hard-min="0" :hard-max="1" />
                </div>
              </details>
            </div>
          </section>

          <section class="editor-section">
            <div class="panel-title-row compact">
              <span class="section-title">常量</span>
              <button class="btn small primary" type="button" @click="addProjectConstant">增加常量</button>
            </div>
            <div v-if="!project.parameters.constants.length" class="empty-state">暂无常量。</div>
            <div v-for="item in project.parameters.constants" :key="item.id" class="parameter-editor">
              <div class="parameter-editor-head">
                <label class="field parameter-name-field"><span>常量名</span><input :value="item.name" class="input" type="text" placeholder="常量名" @input="updateParameterName(item, $event)" /></label>
                <button class="btn small danger parameter-delete" type="button" @click="removeProjectConstant(item.id)">删除常量</button>
              </div>
              <div class="parameter-field-grid">
                <label class="field">
                  <span>类型</span>
                  <CustomSelect v-model="item.type" class="input" @update:model-value="syncParameterType(item)">
                    <option v-for="type in generatorValueTypes" :key="type" :value="type">{{ type }}</option>
                  </CustomSelect>
                </label>
                <GeneratorParameterValueEditor :item="item" label="值" />
              </div>
            </div>
          </section>
            </template>
          </TickActionEditor>
          <CollapsibleCard v-if="hasLegacyTickSource" title="旧版 doTick 脚本">
            <GeneratorExpressionEditor v-model="project.doTick.source" :completions="doTickCompletions" :validation-message="doTickValidationMessage" />
          </CollapsibleCard>
        </template>

        </div>
        <div v-if="selectedEmitter && project.leftTab === 'emitters'" class="emitter-detail-islands">
          <section class="editor-island emitter-detail-heading">
          <div class="panel-title-row">
            <strong class="inspector-emitter-name" :title="selectedEmitter.name">{{ selectedEmitter.name }}</strong>
            <span class="chip">{{ selectedEmitter.displayEmission.enabled ? '展示实体' : usesGpu(selectedEmitter) ? 'GPU' : 'CPU' }}</span>
          </div>
          <nav class="inspector-categories" aria-label="发射器属性分类">
            <button v-for="tab in visibleEmitterPanels" :key="tab.id" class="btn small" :class="{ primary: emitterPanel === tab.id }"
              :aria-pressed="emitterPanel === tab.id" @click="emitterPanel = tab.id">{{ tab.label }}</button>
          </nav>
          </section>
          <div v-inspector-reveal="`${selectedEmitter.id}:${emitterPanel}:${selectedEmitter.emitter.type}`" class="emitter-dock-tab emitter-inspector-stack">
          <section v-if="['shape', 'emission', 'advanced'].includes(emitterPanel)" class="editor-section">
            <template v-if="emitterPanel === 'emission'">
              <label class="field"><span>发射内容</span><CustomSelect class="input" :model-value="selectedEmitter.displayEmission.enabled ? 'display' : 'particle'" @update:model-value="selectedEmitter.displayEmission.enabled = $event === 'display'">
                <option value="particle">粒子</option><option value="display" :disabled="project.sharedGpuSpace.enabled">展示实体</option>
              </CustomSelect></label>
              <GeneratorDisplayEmission v-if="selectedEmitter.displayEmission.enabled" :key="selectedEmitter.id" :config="selectedEmitter.displayEmission" :root="displayRoot" />
            </template>
            <div v-if="emitterPanel === 'shape'" class="grid3">
              <label class="field"><span>发射器类型</span><CustomSelect v-model="selectedEmitter.emitter.type" class="input"><option v-for="type in emitterTypes" :key="type.id" :value="type.id">{{ type.label }}</option></CustomSelect></label>
            </div>

            <div v-if="emitterPanel === 'advanced'" class="gpu-parameter-panel">
              <span v-if="project.sharedGpuSpace.enabled" class="chip">纯 GPU · 共享空间</span>
              <label v-else class="check-row gpu-enable-control"><input v-model="selectedEmitter.useGPU" type="checkbox" />使用 CParticle (GPU)</label>
              <div v-if="usesGpu(selectedEmitter)" class="gpu-parameter-options">
                <label class="field"><span>更新模式</span><CustomSelect v-model="selectedEmitter.gpu.updateMode" class="input"><option value="static">STATIC</option><option value="dynamic">DYNAMIC</option></CustomSelect></label>
                <label class="field"><span>随机种子</span><NumericInput v-model="selectedEmitter.gpu.randomSeed" :step="1" integer placeholder="自动" /></label>
                <label class="field"><span>sign 逻辑标签</span><CustomSelect v-model="selectedEmitter.gpu.signRef" class="input"><option value="">未设置</option><option v-for="sign in project.signs" :key="sign.id" :value="sign.id">{{ sign.name }} = {{ sign.value }}</option></CustomSelect></label>
                <label class="field"><span>metadataFlags</span><NumericInput v-model="selectedEmitter.gpu.metadataFlags" :step="1" integer /></label>
                <label class="field"><span>charge</span><NumericInput v-model="selectedEmitter.gpu.charge" placeholder="留空 = Float.NaN" /></label>
                <label class="field"><span>粒子物理半径（Lennard-Jones）</span><NumericInput v-model="selectedEmitter.gpu.radius" :min="0" /></label>
                <div class="field gpu-command-mask-field">
                  <span>commandMask 类别</span>
                  <div v-if="!project.commandMasks.length" class="sub">请先在 CParticle 掩码页创建命名类别。</div>
                  <label v-for="mask in project.commandMasks" :key="mask.id" class="check-row"><input type="checkbox" :checked="selectedEmitter.gpu.commandMaskRefs.includes(mask.id)" @change="toggleGpuCommandMask(selectedEmitter, mask.id, $event.target.checked)" />{{ mask.name }} = {{ mask.value }}</label>
                </div>
              </div>
            </div>

            <div v-if="emitterPanel === 'advanced'" class="grid2 external-parameter-grid">
              <div class="field-pack external-parameter-option">
                <label class="check-row"><input v-model="selectedEmitter.externalData" type="checkbox" />外放粒子数值数据</label>
                <label v-if="selectedEmitter.externalData" class="field"><span>粒子数值数据变量名</span><input v-model="selectedEmitter.vars.data" class="input" type="text" placeholder="data1" /></label>
              </div>
              <div class="field-pack external-parameter-option">
                <label class="check-row"><input v-model="selectedEmitter.externalTemplate" type="checkbox" />外放粒子数据</label>
                <label v-if="selectedEmitter.externalTemplate" class="field"><span>粒子数据变量名</span><input v-model="selectedEmitter.vars.template" class="input" type="text" placeholder="template1" /></label>
              </div>
            </div>

            <BindableVector v-if="emitterPanel === 'shape'" :card="selectedEmitter" path="emitter.offset" label="父发射器局部偏移" value-type="relative" step="0.1" />

            <EmitterSpecificFields v-if="emitterPanel === 'shape'" :card="selectedEmitter" />

            <div v-if="emitterPanel === 'emission'" class="grid3">
              <label class="field" title="相对于父发射器生命周期，包含该 Tick"><span>生效起点 Tick（含）</span><NumericInput v-model="selectedEmitter.emission.startTick" :min="0" :step="1" integer @commit="restartPreviewAfterEmissionChange(selectedEmitter)" /></label>
              <label class="field" title="相对于父发射器生命周期，包含该 Tick；-1 表示不限制"><span>生效终点 Tick（-1=不限）</span><NumericInput v-model="selectedEmitter.emission.endTick" :min="-1" :step="1" integer @commit="restartPreviewAfterEmissionChange(selectedEmitter)" /></label>
              <label class="field"><span>发射模式</span><CustomSelect v-model="selectedEmitter.emission.mode" class="input" @change="restartPreviewAfterEmissionChange(selectedEmitter)"><option value="continuous">连续 / 每 Tick</option><option value="burst">脉冲 / 按间隔</option><option value="once">单次 / 仅一次</option></CustomSelect></label>
              <label v-if="selectedEmitter.emission.mode === 'burst'" class="field"><span>脉冲间隔 Tick</span><NumericInput v-model="selectedEmitter.emission.burstInterval" :min="1" :step="1" integer @commit="restartPreviewAfterEmissionChange(selectedEmitter)" /></label>
            </div>
          </section>

          <section v-if="['emission', 'motion', 'appearance'].includes(emitterPanel)" class="editor-section">
            <div v-if="emitterPanel === 'emission'" class="grid4">
              <BindableField :card="selectedEmitter" path="particle.countMin" label="最少数量" value-type="int" min="1" step="1" />
              <BindableField :card="selectedEmitter" path="particle.countMax" label="最多数量" value-type="int" min="1" step="1" />
              <BindableField :card="selectedEmitter" path="particle.lifeMin" label="最短寿命 Tick" value-type="int" min="1" step="1" />
              <BindableField :card="selectedEmitter" path="particle.lifeMax" label="最长寿命 Tick" value-type="int" min="1" step="1" />
            </div>
            <div v-if="emitterPanel === 'appearance'" class="grid3 base-param-grid">
              <div class="particle-preview-field">
                <BindableField :card="selectedEmitter" path="render.effectClass" label="Effect" value-type="none" input-type="text" :autocomplete-options="effectAutocompleteOptions" />
                <button type="button" class="btn particle-preview-more" aria-label="预览 Effect" title="预览 Effect" aria-haspopup="dialog" @click="openParticlePreview('effect', selectedEmitter)"><SharedIcon name="ellipsis" /></button>
              </div>
              <div class="particle-preview-field">
                <BindableField :card="selectedEmitter" path="render.textureSheet" label="RenderType" value-type="string" input-type="text" :autocomplete-options="renderTypeAutocompleteOptions" />
                <button type="button" class="btn particle-preview-more" aria-label="预览 RenderType" title="预览 RenderType" aria-haspopup="dialog" @click="openParticlePreview('render', selectedEmitter)"><SharedIcon name="ellipsis" /></button>
              </div>
              <BindableField :card="selectedEmitter" path="particle.visibleRange" label="可见距离" value-type="float" min="1" step="1" />
            </div>
            <div v-if="emitterPanel === 'appearance'" class="grid3">
              <label class="field"><span>颜色渐变</span><input v-model="selectedEmitter.particle.colorGradientEnabled" type="checkbox" /></label>
              <label
                v-if="usesGpu(selectedEmitter) && selectedEmitter.externalData && selectedEmitter.externalTemplate && selectedEmitter.particle.colorGradientEnabled && selectedEmitter.curves.color.enabled"
                class="field"
              >
                <span>引用 simpleData 颜色</span><input v-model="selectedEmitter.gpu.useDataColorCurve" type="checkbox" />
              </label>
            </div>
            <div
              v-if="emitterPanel === 'appearance' && usesGpu(selectedEmitter) && selectedEmitter.externalData && selectedEmitter.externalTemplate && selectedEmitter.particle.colorGradientEnabled && selectedEmitter.curves.color.enabled && selectedEmitter.gpu.useDataColorCurve"
              class="compatibility-note"
            >每个粒子生成时都会从 simpleData 创建颜色曲线。外部修改会生效，但会增加对象分配。</div>
            <BindableColorVector v-if="emitterPanel === 'appearance'" :card="selectedEmitter" path="particle.colorStart" label="起始颜色" inline-controls />
            <BindableColorVector v-if="emitterPanel === 'appearance' && selectedEmitter.particle.colorGradientEnabled" :card="selectedEmitter" path="particle.colorEnd" label="最终颜色" inline-controls />
            <BindableVector v-if="emitterPanel === 'motion'" :card="selectedEmitter" path="particle.velocity" label="速度方向" value-type="vec3" step="0.01" />
            <BindableVector v-if="emitterPanel === 'motion'" :card="selectedEmitter" path="particle.velocityRandom" label="速度随机量" value-type="vec3" min="0" step="0.01" />
            <div v-if="emitterPanel === 'motion'" class="grid3">
              <BindableField :card="selectedEmitter" path="particle.speedMin" label="最小速度" min="0" step="0.01" />
              <BindableField :card="selectedEmitter" path="particle.speedMax" label="最大速度" min="0" step="0.01" />
              <label class="field"><span>速度模式</span><CustomSelect v-model="selectedEmitter.particle.velocityMode" class="input"><option value="fixed">固定方向</option><option value="spawn_relative">从发射点向外</option><option value="spawn_inward">从发射点朝内</option></CustomSelect></label>
            </div>
          </section>

          <section v-if="emitterPanel === 'motion' && !selectedEmitter.displayEmission.enabled" class="editor-section">
            <div class="section-title">物理</div>
            <div class="grid3 physics-grid">
              <BindableField v-if="!usesGpu(selectedEmitter)" :card="selectedEmitter" path="physics.gravity" label="重力强度（0=关闭）" min="0" step="0.01" />
              <label class="field"><span>{{ usesGpu(selectedEmitter) ? 'GPU 方块碰撞' : '粒子物理碰撞' }}</span><CustomSelect :model-value="String(selectedEmitter.physics.collision)" class="input" @update:model-value="selectedEmitter.physics.collision = $event === 'true'"><option value="false">关闭</option><option value="true">开启</option></CustomSelect></label>
              <label v-if="!usesGpu(selectedEmitter)" class="field">
                <span>粒子碰撞目标</span>
                <input
                  class="input"
                  type="text"
                  :disabled="!selectedEmitter.physics.collision"
                  :value="selectedEmitter.physics.collisionTargets.join(', ')"
                  placeholder="留空表示所有 sign"
                  @input="updateCollisionTargets(selectedEmitter, $event.target.value)"
                />
              </label>
            </div>
            <div v-if="usesGpu(selectedEmitter)" class="compatibility-note">GPU 碰撞写入 ControlableCParticleData.blockCollision；碰撞目标仅用于 CPU 粒子的 sign 筛选。CParticle 运动使用独立的 Force Commands。</div>
          </section>
          <GeneratorCollisionBlocks v-if="emitterPanel === 'motion' && !selectedEmitter.displayEmission.enabled" v-model="project.previewCollisionBlocks" />

          <section v-if="emitterPanel === 'appearance'" class="editor-section appearance-pose">
            <div class="section-title">渲染与姿态</div>
            <div class="grid3">
              <label class="field"><span>相机模式</span><CustomSelect v-model="selectedEmitter.render.billboardMode" class="input" @update:model-value="syncBillboardScaleMode(selectedEmitter)"><option v-for="mode in billboardModes" :key="mode.id" :value="mode.id">{{ mode.label }}</option></CustomSelect></label>
              <GeneratorParticleRenderFields :render="selectedEmitter.render" />
              <GeneratorTemplateFields :card="selectedEmitter" :project="project" :field-component="BindableField" :color-component="BindableColorVector" compact />
            </div>
            <div class="grid3">
              <BindableField :card="selectedEmitter" path="render.roll" :label="selectedEmitter.render.billboardMode === 'none' && selectedEmitter.render.relativeRotation ? '滚转基础偏移 °' : '滚转角 °'" step="1" />
              <template v-if="selectedEmitter.render.billboardMode === 'axis_billboard'">
                <label class="field"><span>轴向偏航角 °</span><NumericInput :step="1" :model-value="axisYaw(selectedEmitter)" @commit="updateAxisAngle(selectedEmitter, 'yaw', $event)" /></label>
                <label class="field"><span>轴向俯仰角 °</span><NumericInput :step="1" :model-value="axisPitch(selectedEmitter)" @commit="updateAxisAngle(selectedEmitter, 'pitch', $event)" /></label>
              </template>
              <template v-else-if="selectedEmitter.render.billboardMode === 'none'">
                <BindableField :card="selectedEmitter" path="render.yaw" :label="selectedEmitter.render.relativeRotation ? '偏航基础偏移 °' : '偏航角 °'" step="1" />
                <BindableField :card="selectedEmitter" path="render.pitch" :label="selectedEmitter.render.relativeRotation ? '俯仰基础偏移 °' : '俯仰角 °'" step="1" />
              </template>
            </div>
            <label v-if="selectedEmitter.render.billboardMode === 'none'" class="field">
              <span>相对出生位置旋转</span><input v-model="selectedEmitter.render.relativeRotation" type="checkbox" />
            </label>
            <div class="grid3">
              <label class="field"><span>缩放模式</span><CustomSelect v-model="selectedEmitter.render.scaleMode" class="input"><option v-for="mode in scaleModeOptions(selectedEmitter)" :key="mode.id" :value="mode.id">{{ mode.label }}</option></CustomSelect></label>
              <BindableField :card="selectedEmitter" path="render.baseScale.x" label="宽度倍率" value-type="float" min="0" step="0.01" />
              <BindableField :card="selectedEmitter" path="render.baseScale.y" label="高度倍率" value-type="float" min="0" step="0.01" />
            </div>
            <div class="grid3 sign-grid-row">
              <div v-if="!usesGpu(selectedEmitter)" class="field-pack sign-field-wrap" :class="{ 'duplicate-sign-field': duplicateEmitterSignCount(selectedEmitter) }">
                <BindableField :card="selectedEmitter" path="render.sign" label="标记值" value-type="int" step="1" />
                <small v-if="duplicateEmitterSignCount(selectedEmitter)" class="duplicate-sign-message">
                  与 {{ duplicateEmitterSignCount(selectedEmitter) }} 个启用发射器 sign 重复
                </small>
              </div>
              <BindableField :card="selectedEmitter" path="render.speedLimit" label="速度上限" min="0" step="1" />
            </div>
          </section>

          <section v-if="emitterPanel === 'curves'" class="editor-section">
            <div class="section-title">粒子大小</div>
            <div class="grid2">
              <BindableField :card="selectedEmitter" path="particle.sizeMin" label="最小大小" min="0" step="0.01" />
              <BindableField :card="selectedEmitter" path="particle.sizeMax" label="最大大小" min="0" step="0.01" />
            </div>
            <div class="section-title">生命周期曲线 · 粒子年龄 0–100%</div>
            <div class="curve-stack">
              <div class="curve-option-row">
                <label class="check-row"><input v-model="selectedEmitter.curves.size.syncAxes" type="checkbox" />大小同步</label>
                <label v-if="!usesGpu(selectedEmitter)" class="check-row"><input v-model="selectedEmitter.curves.rotation.syncAxes" type="checkbox" />旋转同步</label>
              </div>
              <label class="field"><span>曲线通道</span><CustomSelect class="input" :model-value="activeCurveChannel.id" @update:model-value="curveChannel = $event"><option v-for="channel in curveChannels" :key="channel.id" :value="channel.id">{{ channel.title }}</option></CustomSelect></label>
              <LifecycleCurveEditor :key="`${selectedEmitter.id}/${activeCurveChannel.id}`" v-bind="activeCurveChannel" toggleable />
            </div>
          </section>
          </div>
        </div>

        <div v-else-if="project.leftTab === 'emitters'" class="empty-state">暂无发射器。</div>
        </template>
      </GeneratorDockPane>
    </main>

    <section v-show="project.pageMode !== 'editor'" class="generator-code-page">
      <div class="generator-panel code-panel-wide">
        <div class="panel-title-row">
          <strong>Kotlin 输出</strong>
          <div class="inline-actions">
            <button class="btn small" @click="exportKotlinWithShell"><SharedIcon name="download" />保存代码</button>
            <button class="btn small primary" @click="copyKotlin"><SharedIcon name="copy" />复制代码</button>
          </div>
        </div>
        <div v-if="hasEnabledFluidFlowForce" class="compatibility-note">FluidFlow 还需要客户端通过 CParticleForceResourceRegistry 注册 CParticleForceResourceBinding；这里仅生成声明式资源引用。</div>
        <pre class="kotlin-output"><code v-html="highlightedKotlinOutput"></code></pre>
      </div>
    </section>
    <GeneratorSettingsModal
      :open="settingsOpen"
      :project="project"
      :theme-options="generatorThemeOptions"
      :active-theme="appTheme"
      :message="settingsMessage"
      :message-is-error="settingsMessageIsError"
      @close="closeGeneratorSettings"
      @reset-layout="layoutControls?.requestReset()"
      @reset-project="requestProjectReset"
      @lifecycle-change="restartPreviewAfterRootLifecycleChange"
      @open-hotkeys="openGeneratorHotkeys"
      @export-settings="exportGeneratorSettings"
      @import-settings="importGeneratorSettings"
      @update-theme="appTheme = $event"
    />
    <GeneratorHotkeysModal
      :open="hotkeysOpen"
      :hotkeys="project.settings.hotkeys"
      :hotkey-defs="hotkeyDefs"
      :capturing-key="hotkeyCaptureKey"
      :hint="hotkeyHint"
      @close="closeGeneratorHotkeys"
      @start-capture="startHotkeyCapture"
      @clear-hotkey="clearHotkey"
      @reset-hotkeys="resetAllHotkeys"
    />
    <ParticlePreviewDialog v-if="particlePreview" :kind="particlePreview.kind" :selected="particlePreview.selected" :options="particlePreview.options" @select="chooseParticlePreview" @close="particlePreview = null" />
  </div>
  <div v-else class="generator-loading" role="status">正在打开项目...</div>
</template>

<script setup>
import { RouterLink } from 'vue-router';
import { vInspectorReveal } from '../modules/generator/inspector-motion.ts';
import '../assets/styles/managed-workspace-editor.css';
import CollapsibleCard from '../components/CollapsibleCard.vue';
import VectorInput from '../components/VectorInput.vue';
import TickActionEditor from '../components/TickActionEditor.vue';
import GeneratorParticleRenderFields from '../components/GeneratorParticleRenderFields.vue';
import { parseGeneratorVectorValue as parseTickVector } from '../modules/generator/parameter-values.ts';
import { effectiveGeneratorProject, sharedGpuSpaceErrors } from '../modules/generator/shared-gpu-space.js';
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, Teleport, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router';
import PreviewCanvas from '../components/PreviewCanvas.vue';
import GeneratorPathInspector from '../components/GeneratorPathInspector.vue';
import CustomSelect from '../components/CustomSelect.vue';
import GeneratorDeathRespawnEditor from '../components/GeneratorDeathRespawnEditor.vue';
import GeneratorTemplateFields from '../components/GeneratorTemplateFields.vue';
import ParticlePreviewDialog from '../components/ParticlePreviewDialog.vue';
import GeneratorCollisionBlocks from '../components/GeneratorCollisionBlocks.vue';
import { createPathViewport } from '../modules/generator/path-viewport.js';
import { createCollisionViewport } from '../modules/generator/collision-viewport.js';
import { createMotionViewport } from '../modules/generator/motion-viewport.js';
import { evaluateParticlePath, validateParticlePath, pathCommandScopes, insertPathAnchor, remapPathPointBindings } from '../modules/generator/path.js';
import GeneratorDockPane from '../components/GeneratorDockPane.vue';
import SharedIcon from '../components/SharedIcon.vue';
import { canRefreshPathPreview, isPreviewScaleEdit } from '../modules/generator/preview-update.js';
import LifecycleCurveEditor from '../components/LifecycleCurveEditor.vue';
import GeneratorParameterValueEditor from '../components/GeneratorParameterValueEditor.vue';
import NumericInput from '../components/NumericInput.vue';
import { beginNumericScrub } from '../modules/controls/numeric-scrub.ts';
import GeneratorExpressionEditor from '../components/GeneratorExpressionEditor.vue';
import GeneratorSettingsModal from '../components/GeneratorSettingsModal.vue';
import GeneratorHotkeysModal from '../components/GeneratorHotkeysModal.vue';
import CParticleForceEditor from '../components/CParticleForceEditor.vue';
import CParticleResourceEditor from '../components/CParticleResourceEditor.vue';
import CParticleMaskEditor from '../components/CParticleMaskEditor.vue';
import { highlightKotlin } from '../utils/code-highlight.ts';
import { downloadTextFile } from '../utils/file.ts';
import WorkspaceLayoutControls from '../components/WorkspaceLayoutControls.vue';
import { onAppThemeChange, readAppTheme, watchAppTheme, writeAppTheme } from '../modules/theme/app-theme.js';
import { refreshShellCustomSelects } from '../modules/theme/custom-select.js';
import {
  BILLBOARD_MODES,
  CPARTICLE_FORCE_MAX_COMMANDS,
  COMMAND_TYPE_OPTIONS,
  EFFECT_OPTIONS,
  EMITTER_TYPES,
  GENERATOR_VALUE_TYPES,
  GENERATOR_HOTKEY_DEFAULTS,
  GENERATOR_THEME_OPTIONS,
  TEXTURE_SHEET_OPTIONS,
  createCParticleForceCommand,
  createCParticleForceResource,
  createCommandQueue,
  createDefaultCommandParams,
  createEmitterCard,
  createGeneratorConstant,
  createGeneratorProject,
  createGeneratorVariable,
  createQueueCommand,
  countDuplicateEmitterSigns,
  nextAvailableCParticleCommandMaskValue,
  nextAvailableCParticleDefinitionName,
  nextAvailableCParticleSignValue,
  normalizeCollisionTargets,
  normalizeGeneratorProject
} from '../modules/generator/defaults.js';
import { generateEmitterKotlin } from '../modules/generator/codegen.js';
import { clampNumber } from '../modules/generator/curves.js';
import { createGeneratorPreviewRuntime, firstPreviewEmissionTick } from '../modules/generator/preview-simulation.js';
import GeneratorPreviewTimeline from '../components/GeneratorPreviewTimeline.vue';
import GeneratorDisplayEmission from '../components/GeneratorDisplayEmission.vue';
import { createDisplayLayer } from '../modules/display/layer.ts';
import { evaluateEmittedDisplay } from '../modules/generator/display-preview.ts';
import { hydrateCParticleTexturePreviews } from '../modules/generator/cparticle-texture-preview.js';
import {
  consumePendingGeneratorProject,
  getElectronShell,
  openProjectResult,
  sanitizeFileBase,
  workspaceProjectFromRoute
} from '../services/shell/electron-shell.js';
import { tryExportWorkspaceKotlin, workspaceEmitterKotlin } from '../services/shell/workspace-kotlin.js';
import { readAutoSaveIntervals, readCurrentBackupEnabled } from '../modules/preferences/auto-save.js';
import { classifyProjectData, parseProjectText } from '../modules/projects/project-format.ts';
import { getProjectRepository } from '../services/repositories/project-repository.js';
import { evaluatePointsProject } from '../modules/pointsbuilder/evaluator.js';
import {
  calculateGeneratorNumericScrubValue,
  formatGeneratorVectorValue,
  filterGeneratorBindingsByType,
  filterGeneratorValueNameInput
} from '../modules/generator/parameter-values.ts';
import {
  collectGeneratorValueEntries,
  createGeneratorBindingResolver,
  generatorBindingType
} from '../modules/generator/bindings.js';
import {
  analyzeGeneratorDoTick,
  applyGeneratorExpressionCompletion,
  buildGeneratorExpressionCompletions,
  isLikelyIncompleteGeneratorExpression,
  validateGeneratorExpression
} from '../modules/generator/expression-runtime.js';
import {
  getProjectNodes
} from '../modules/pointsbuilder/defaults.js';
import {
  eventToHotkey,
  hotkeyMatchEvent,
  hotkeyToHuman
} from '../modules/pointsbuilder/hotkeys.js';

const STORAGE_KEY = 'vue_emitter_generator_state_v2';
const AUTO_SAVE_DELAY_MS = 350;
const MAX_PREVIEW_UPDATES_PER_SECOND = 60;
const previewCanvasRef = ref(null);
const route = useRoute();
const router = useRouter();
const managedWorkspace = computed(() => Boolean(workspaceProjectFromRoute(route)));
const displayRoot = computed(() => workspaceProjectFromRoute(route)?.root || '');
let displayLayer, displayCamera, displayError = '';
const projectRepository = getProjectRepository();
const fpsText = ref('--');
const previewTick = ref(0);
const soloEmitterId = ref('');
const previewPoints = shallowRef([]);
const previewErrors = ref([]);
const previewWarnings = ref([]);
const visibleAutocompleteIds = ref(new Set());
const settingsOpen = ref(false);
const hotkeysOpen = ref(false);
const hotkeyCaptureKey = ref('');
const settingsMessage = ref('');
const settingsMessageIsError = ref(false);
const HOTKEY_HINT_IDLE = '点击“设置”后按下按键（Esc 取消，Backspace 清空）。';
const hotkeyHint = computed(() => {
  if (!hotkeyCaptureKey.value) return HOTKEY_HINT_IDLE;
  const def = hotkeyDefs.find((item) => item.key === hotkeyCaptureKey.value);
  return `正在设置：${def?.label || hotkeyCaptureKey.value}（Esc 取消，Backspace 清空）`;
});
const project = ref(createGeneratorProject(loadSavedProject()));
const currentProjectPath = ref('');
const projectReady = ref(!String(route.query.projectId || ''));
const loadedProjectId = ref('');
let previewRuntime = createGeneratorPreviewRuntime();
let lastPreviewDocument = effectDocument(project.value);
const dockWidth = ref(400);
const objectWidth = ref(260);
try {
  const layout = JSON.parse(localStorage.getItem('coo-emitter-dock-layout') || '{}');
  dockWidth.value = clampNumber(layout.width, 320, 800, 400);
  objectWidth.value = clampNumber(layout.objectWidth, 200, 600, 260);
} catch { /* 损坏的布局不会影响项目。 */ }
let tickTimer = 0;
let disposed = false;
let panelResize = null;
let historyTimer = 0;
let indexedSaveTimer = 0;
let projectLoadToken = 0;
let textureHydrationGeneration = 0;
let indexedSaveQueue = Promise.resolve();
let historyApplying = false;
let suppressNextProjectAutoSave = false;
let savedFileSnapshot = JSON.stringify(project.value);
const undoStack = [];
const redoStack = [];
const activeNumericScrubs = new Set();
provide(beginNumericScrub, beginNumericScrubHistory);
const pathWorkspace = ref(false);
const emitterMotionWorkspace = ref(false);
const pathWorkspaceTitle = computed(() => !pathWorkspace.value ? '路径工作区' : emitterMotionWorkspace.value ? '发射器运动预览' : '粒子路径');
const editablePath = computed(() => emitterMotionWorkspace.value ? selectedEmitter.value?.previewMotion : selectedEmitter.value?.path);
const motionInspectorCard = computed(() => ({ id: selectedEmitter.value.id, name: selectedEmitter.value.name, path: editablePath.value }));
const emitterPanel = ref('emission');
const selectedForceCommandId = ref('');
const activeForceCommandId = computed(() => project.value.forceCommands.find((c) => c.id === selectedForceCommandId.value)?.id
  || project.value.forceCommands[0]?.id || '');
const emitterPanels = [
  { id: 'emission', label: '发射' }, { id: 'shape', label: '形状' }, { id: 'motion', label: '运动' },
  { id: 'appearance', label: '外观' }, { id: 'curves', label: '生命周期' }, { id: 'advanced', label: '高级' }
];
const activeWorkspace = computed(() => pathWorkspace.value ? 'paths' : project.value.leftTab);
const inspectorTitle = computed(() => activeWorkspace.value === 'emitters' ? '发射器检查器'
  : pathWorkspace.value ? pathWorkspaceTitle.value
    : leftTabGroups.flatMap(group => group.tabs).find(tab => tab.id === activeWorkspace.value)?.label || '检查器');
const workspaceCounts = computed(() => ({
  emitters: project.value.emitters.length,
  queues: project.value.commandQueues.length,
  force_commands: project.value.forceCommands.length,
  death: project.value.deathRespawn.enabled ? project.value.deathRespawn.stages.length : 0,
  resources: project.value.forceResources.length,
}));
const pathContext = ref(false);
const pathPanel = ref('path');
const selectedPathTargetsAll = computed(() => selectedEmitter.value?.path.enabled
  && (!selectedEmitter.value.path.selector || selectedEmitter.value.path.selector.type === 'All'));
const pathEditing = ref(false);
const pathVisible = ref(true);
const pathSelection = ref({ index: 0, part: 'position' });
const selectedPathIndices = computed(() => pathSelection.value.indices || [pathSelection.value.index]);
const anchorAddShortcut = computed(() => ['Insert', 'KeyA'].find(key => !Object.values(project.value.settings.hotkeys || {}).some(binding => binding.split('+').at(-1) === key)));
const canDeletePathAnchors = computed(() => selectedPathIndices.value.length > 0 && (editablePath.value?.points.length || 0) - selectedPathIndices.value.length >= 2);
const pathAxis = ref('');
const pathSnap = ref(false);
const pathSnapStep = ref(0.25);
const pathReferenceAge = ref(0);
const pathDraft = shallowRef(null);
const pathCandidate = shallowRef(null);
let pathViewport = null;
let collisionViewport = null;
let motionViewport = null;
let pathTransaction = false;
let pathBeforeCommit = null;

function selectPathEmitter(id) {
  pathViewport?.cancel();
  cancelPathDraft();
  pathCandidate.value = null;
  project.value.selectedEmitterId = id;
  pathSelection.value = { index: 0, part: 'position' };
  pathContext.value = pathWorkspace.value;
}
function openPath(id, emitterMotion = false) {
  const firstOpen = !pathWorkspace.value || emitterMotionWorkspace.value !== emitterMotion;
  selectPathEmitter(id);
  project.value.leftTab = 'emitters';
  pathWorkspace.value = true;
  emitterMotionWorkspace.value = emitterMotion;
  pathEditing.value = true;
  pathContext.value = true;
  pathPanel.value = 'path';
  if (firstOpen) nextTick(() => pathViewport?.focus());
}
function switchPathWorkspace(motion) {
  if (!pathWorkspace.value || motion !== emitterMotionWorkspace.value) openPath(project.value.selectedEmitterId, motion);
}
function soloEmitter(card) {
  if (project.value.selectedEmitterId !== card.id) selectPathEmitter(card.id);
  soloEmitterId.value = soloEmitterId.value === card.id ? '' : card.id;
}
function selectPathAnchor(index, event) {
  const previous = selectedPathIndices.value;
  const indices = event?.shiftKey || event?.ctrlKey || event?.metaKey
    ? previous.includes(index) ? previous.filter(i => i !== index) : [...previous, index]
    : [index];
  pathSelection.value = { index: indices.includes(index) ? index : indices.at(-1) ?? index, part: 'position', indices };
  pathContext.value = true;
  pathPanel.value = 'point';
  pathEditing.value = true;
}
function addPathAnchor() {
  const path = editablePath.value;
  if (!path || path.points.length >= 16) return;
  const index = Math.min(pathSelection.value.index, path.points.length - 1);
  beginPathDraft();
  const order = path.points.map((_, i) => i);
  order.splice(index + 1, 0, -1);
  if (!emitterMotionWorkspace.value) selectedEmitter.value.bindings = remapPathPointBindings(selectedEmitter.value.bindings, order);
  commitPath(insertPathAnchor(path, index), { syncVariables: false });
  selectPathAnchor(index + 1);
}
function deletePathAnchors() {
  if (!canDeletePathAnchors.value) return;
  const path = editablePath.value;
  const points = path.points.filter((_, index) => !selectedPathIndices.value.includes(index));
  beginPathDraft();
  if (!emitterMotionWorkspace.value) {
    selectedEmitter.value.bindings = remapPathPointBindings(selectedEmitter.value.bindings,
      path.points.flatMap((_, index) => selectedPathIndices.value.includes(index) ? [] : [index]));
  }
  commitPath({ ...path, points }, { syncVariables: false });
  selectPathAnchor(Math.min(pathSelection.value.index, points.length - 1));
}
function anchorShortcut(event) {
  if (event.code !== anchorAddShortcut.value || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey
    || event.target.closest('input, textarea, select, [contenteditable=true]')) return;
  event.preventDefault();
  event.stopPropagation();
  addPathAnchor();
}
function closePathWorkspace() {
  pathViewport?.cancel();
  cancelPathDraft();
  pathCandidate.value = null;
  pathWorkspace.value = false;
  emitterMotionWorkspace.value = false;
  pathEditing.value = false;
}
function beginPathDraft() {
  if (pathTransaction) return;
  window.clearTimeout(historyTimer);
  pushHistorySnapshot();
  pathBeforeCommit = effectDocument(project.value);
  pathTransaction = true;
}
function commitPathBinding({ path, name, declare, type, value }) {
  const card = selectedEmitter.value;
  if (!card) return;
  beginPathDraft();
  if (declare) {
    const names = new Set([...project.value.parameters.variables, ...project.value.parameters.constants].map(item => item.name));
    const base = `emitter${project.value.emitters.indexOf(card) + 1}_${path.replaceAll('.', '_')}`;
    name = base;
    for (let i = 2; names.has(name); i++) name = `${base}_${i}`;
    project.value.parameters.variables.push(createGeneratorVariable({
      name, type, value: type === 'Vec3' ? formatGeneratorVectorValue('Vec3', value) : value
    }));
  }
  card.bindings ||= {};
  if (name) card.bindings[path] = name;
  else delete card.bindings[path];
  commitPath(card.path);
}
function replacePath(path) {
  beginPathDraft();
  if (!emitterMotionWorkspace.value) {
    selectedEmitter.value.bindings = Object.fromEntries(Object.entries(selectedEmitter.value.bindings || {}).filter(([key]) => !key.startsWith('path.')));
  }
  commitPath(path);
}
function viewportPathDefaults(path) {
  if (emitterMotionWorkspace.value) return path;
  const card = selectedEmitter.value;
  const next = JSON.parse(JSON.stringify(path));
  for (const key of Object.keys(card?.bindings || {})) {
    if (!key.startsWith('path.')) continue;
    const field = key.slice(5);
    setPath(next, field, getPath(card.path, field));
  }
  return next;
}
function updatePathDraft(path) {
  beginPathDraft();
  pathDraft.value = path;
  if (!emitterMotionWorkspace.value) refreshPathParticles();
}
function cancelPathDraft() {
  pathDraft.value = null;
  pathTransaction = false;
  if (!emitterMotionWorkspace.value) refreshPathParticles();
}
function refreshPathParticles() {
  const card = selectedEmitter.value;
  if (!card) return;
  const next = pathDraft.value
    ? { ...project.value, emitters: project.value.emitters.map((c) => c.id === card.id ? { ...c, path: pathDraft.value } : c) }
    : project.value;
  previewRuntime.refreshPaths(next);
  syncPreviewPoints();
}
async function commitPath(path, { syncVariables = true } = {}) {
  const emitterMotion = emitterMotionWorkspace.value;
  if (!selectedEmitter.value || validateParticlePath(path).length || (emitterMotion && path.playPeriodTicks < 1)) return;
  beginPathDraft();
  const card = selectedEmitter.value;
  const nextPath = JSON.parse(JSON.stringify(path));
  if (emitterMotion) {
    card.previewMotion = nextPath;
  } else {
    for (const [key, name] of Object.entries(card.bindings || {})) {
      if (!syncVariables || !key.startsWith('path.')) continue;
      const field = key.slice(5), next = getPath(path, field);
      if (JSON.stringify(next) === JSON.stringify(getPath(card.path, field))) continue;
      const variable = project.value.parameters.variables.find(item => item.name === name);
      if (variable) variable.value = variable.type === 'Vec3' ? formatGeneratorVectorValue('Vec3', next) : next;
    }
    card.path = nextPath;
  }
  pathDraft.value = null;
  await nextTick();
  window.clearTimeout(historyTimer);
  pathTransaction = false;
  pushHistorySnapshot();
  if (!emitterMotion && canRefreshPathPreview(pathBeforeCommit, effectDocument(project.value))) refreshPathParticles();
  else restartPreviewPreservingPlayback(emitterMotion && !project.value.playing ? previewTick.value : 0);
}
function effectDocument(value) {
  return JSON.stringify({ emitters: value.emitters, commandQueues: value.commandQueues, forceCommands: value.forceCommands,
    forceResources: value.forceResources, signs: value.signs, commandMasks: value.commandMasks,
    parameters: value.parameters, rootLifecycle: value.rootLifecycle, interpolator: value.interpolator, doTick: value.doTick, sharedGpuSpace: value.sharedGpuSpace,
    deathBehavior: value.deathBehavior, deathRespawn: value.deathRespawn, previewCollisionBlocks: value.previewCollisionBlocks });
}
const gpuSpaceErrors = computed(() => sharedGpuSpaceErrors(project.value));
const hasLegacyTickSource = computed(() => Boolean(project.value.doTick.source));
const usesGpu = card => project.value.sharedGpuSpace.enabled || card?.useGPU === true;
function updateSharedGpuVector(key, value) {
  project.value.sharedGpuSpace[key] = parseTickVector('Vec3', value);
}
function restartPreviewPreservingPlayback(tick = 0) {
  previewRuntime.reset();
  previewRuntime.seek(project.value, tick);
  syncPreviewFrame();
}
function attachPreviewViewport(context) {
  displayLayer?.dispose();
  displayCamera = context.camera;
  displayLayer = createDisplayLayer(displayRoot.value, context.scene, message => { displayError = message; }, context.gridBlend);
  syncPreviewPoints();
  pathViewport?.dispose();
  collisionViewport?.dispose();
  motionViewport?.dispose();
  motionViewport = createMotionViewport(context.scene);
  syncMotionViewport();
  collisionViewport = createCollisionViewport(context, (updates) => {
    pushHistorySnapshot();
    project.value.previewCollisionBlocks = project.value.previewCollisionBlocks.map(block =>
      updates.has(block.id) ? { ...block, ...updates.get(block.id) } : block);
    pushHistorySnapshot();
  });
  syncCollisionViewport();
  pathViewport = createPathViewport(context, {
    begin: beginPathDraft, draft: (path) => updatePathDraft(viewportPathDefaults(path)), commit: (path) => commitPath(viewportPathDefaults(path)), cancel: cancelPathDraft,
    select: (selection) => { pathSelection.value = selection; },
    emitter: selectPathEmitter,
    axis: (axis) => { pathAxis.value = axis; }
  });
  syncPathViewport();
}
function syncCollisionViewport() {
  const { leftTab, pageMode, previewCollisionBlocks, settings } = project.value;
  collisionViewport?.setState({
    active: !pathWorkspace.value && pageMode === 'editor' && leftTab === 'emitters',
    blocks: previewCollisionBlocks,
    snap: { move: settings.collisionMoveSnap, angle: settings.collisionAngleSnap, scale: settings.collisionScaleSnap }
  });
}
function syncMotionViewport() {
  const { leftTab, pageMode } = project.value;
  const id = selectedEmitter.value?.id;
  const visible = !pathWorkspace.value && pageMode === 'editor' && leftTab === 'emitters'
    && emitterPanel.value === 'motion' && (!activeSoloEmitter.value || activeSoloEmitter.value.id === id);
  motionViewport?.setState(visible ? previewRuntime.getEmitterVelocity(id) : null);
}
watch(() => [emitterPanel.value, pathWorkspace.value, project.value.leftTab, project.value.pageMode,
  project.value.selectedEmitterId, soloEmitterId.value], syncMotionViewport);

watch(() => [pathWorkspace.value, project.value.pageMode, project.value.leftTab, project.value.previewCollisionBlocks,
  project.value.settings.collisionMoveSnap, project.value.settings.collisionAngleSnap, project.value.settings.collisionScaleSnap],
syncCollisionViewport, { flush: 'post' });

function syncPathViewport() {
  const card = activeSoloEmitter.value && activeSoloEmitter.value.id !== selectedEmitter.value?.id
    ? null : selectedEmitter.value;
  const motion = emitterMotionWorkspace.value;
  const emitterPosition = card && previewRuntime.getEmitterPosition(card.id);
  const path = pathCandidate.value || (motion ? pathDraft.value || editablePath.value
    : card ? previewRuntime.resolvePath(project.value, { ...card, path: pathDraft.value || card.path }) : null);
  const lifetime = motion ? path?.playPeriodTicks || 40 : card?.particle.lifeMax || 40;
  const progress = path && !validateParticlePath(path).length
    ? evaluateParticlePath(path, pathReferenceAge.value, lifetime).progress : 0;
  pathViewport?.setState({
    path, owner: card?.id, visible: pathVisible.value, showPath: pathWorkspace.value,
    origin: motion ? emitterPosition?.base || card?.emitter.offset : null,
    emitters: project.value.emitters.filter((c) => (!activeSoloEmitter.value || c.id === activeSoloEmitter.value.id)
      && !Object.keys(c.bindings || {}).some((key) => key.startsWith('emitter.offset')))
      .map((c) => ({ id: c.id, position: previewRuntime.getEmitterPosition(c.id)?.position || c.emitter.offset })),
    currentPosition: motion ? emitterPosition?.position : previewRuntime.getPathMarker(card?.id)?.position,
    editing: pathWorkspace.value && pathEditing.value && !pathCandidate.value,
    selection: pathSelection.value, axis: pathAxis.value, snap: pathSnap.value, snapStep: pathSnapStep.value,
    ctrlSnapStep: project.value.settings.pathCtrlSnapStep, shiftSnapStep: project.value.settings.pathShiftSnapStep,
    boundFields: motion ? [] : Object.keys(card?.bindings || {}).filter(key => key.startsWith('path.points.')).map(key => key.slice('path.points.'.length)),
    progress, referenceAge: pathReferenceAge.value, lifetime,
    birth: { position: selectedEmitter.value?.emitter.offset || { x: 0, y: 0, z: 0 }, age: 0 },
    reservedKeys: Object.values(project.value.settings.hotkeys || {})
  });
}
const effectiveProject = computed(() => effectiveGeneratorProject(project.value));
function scopedPathCommands(id) {
  return pathCommandScopes(effectiveProject.value, id);
}
function isPathCommandLocked(id) {
  return scopedPathCommands(id).some((c) => !c.path.mutedCommandIds.includes(id));
}

const leftTabGroups = [
  {
    id: 'emitters',
    label: '发射器',
    tabs: [
      { id: 'emitters', label: '发射器列表', icon: 'coo-generator' },
      { id: 'paths', label: '路径与运动', icon: 'spline' },
    ]
  },
  {
    id: 'simulation',
    label: '模拟',
    tabs: [
      { id: 'queues', label: 'CPU 粒子处理力', icon: 'coo-cpu' },
      { id: 'force_commands', label: 'GPU 粒子处理力', icon: 'coo-gpu' },
      { id: 'death', label: '死亡与重生', icon: 'repeat' }
    ]
  },
  {
    id: 'project',
    label: '项目',
    tabs: [
      { id: 'project', label: '项目与变量', icon: 'coo-variable' },
      { id: 'tick', label: '每 Tick 行为', icon: 'file-code' },
      { id: 'resources', label: 'Force 资源', icon: 'folder' },
      { id: 'cparticle_masks', label: 'CParticle 标记与掩码', icon: 'coo-tag' }
    ]
  },
];

const emitterTypes = EMITTER_TYPES;
const billboardModes = BILLBOARD_MODES;
const effectOptions = EFFECT_OPTIONS;
const textureSheetOptions = TEXTURE_SHEET_OPTIONS;
const effectAutocompleteOptions = EFFECT_OPTIONS.map((item) => ({ value: item.className, label: item.label }));
const renderTypeAutocompleteOptions = TEXTURE_SHEET_OPTIONS.map((item) => ({ value: item.id, label: item.label }));
const particlePreview = shallowRef(null);

function openParticlePreview(kind, card) {
  const path = kind === 'effect' ? 'render.effectClass' : 'render.textureSheet';
  particlePreview.value = {
    kind,
    card,
    path,
    selected: String(getBinding(card, path) || getPath(card, path) || ''),
    options: kind === 'render' ? renderTypeAutocompleteOptions : undefined
  };
}

function chooseParticlePreview(value) {
  const { card, path, kind } = particlePreview.value;
  if (kind === 'render') setBinding(card, path, '');
  setPath(card, path, value);
}
const generatorValueTypes = GENERATOR_VALUE_TYPES;
const commandTypeOptions = COMMAND_TYPE_OPTIONS;
const cparticleForceLimit = CPARTICLE_FORCE_MAX_COMMANDS;
const enabledCParticleForceCount = computed(() => project.value.forceCommands.filter((command) => command.enabled !== false).length);
const textureForceResourceCount = computed(() => project.value.forceResources.filter((resource) => resource.kind === 'texture').length);
const fluidForceResourceCount = computed(() => project.value.forceResources.filter((resource) => resource.kind === 'fluid').length);
const nextCParticleCommandMaskValue = computed(() => nextAvailableCParticleCommandMaskValue(project.value.commandMasks));
const generatorThemeOptions = GENERATOR_THEME_OPTIONS;
const hotkeyFields = [
  { key: 'toggleSettings', label: '设置' },
  { key: 'playPause', label: '播放 / 暂停' },
  { key: 'clearParticles', label: '清理粒子' },
  { key: 'resetCamera', label: '重置镜头' },
  { key: 'fullscreen', label: '全屏预览' },
  { key: 'deleteEmitter', label: '删除发射器' },
  { key: 'undo', label: '撤销' },
  { key: 'redo', label: '重做' }
];
const hotkeyDefs = hotkeyFields.map((item) => ({
  ...item,
  desc: `默认 ${hotkeyToHuman(GENERATOR_HOTKEY_DEFAULTS[item.key]) || '未设置'}`
}));

const selectedEmitter = computed(() => project.value.emitters.find((card) => card.id === project.value.selectedEmitterId) || project.value.emitters[0] || null);
const visibleEmitterPanels = computed(() => selectedEmitter.value?.displayEmission.enabled
  ? emitterPanels.filter(tab => ['emission', 'motion', 'shape'].includes(tab.id)) : emitterPanels);
watch(visibleEmitterPanels, tabs => {
  if (!tabs.some(tab => tab.id === emitterPanel.value)) emitterPanel.value = 'emission';
});
const activeSoloEmitter = computed(() => project.value.emitters.find(card => card.id === soloEmitterId.value));
const firstEmissionTick = computed(() => firstPreviewEmissionTick(activeSoloEmitter.value || selectedEmitter.value, project.value.rootLifecycle));
const waitingForEmission = computed(() => firstEmissionTick.value !== null && previewTick.value < firstEmissionTick.value);
const previewTimelineMax = computed(() => Math.max(
  1, Number(project.value.previewTicks) || 0, previewTick.value, firstEmissionTick.value ?? 0
));
watch(activeSoloEmitter, (card) => {
  if (!card) soloEmitterId.value = '';
  syncPreviewPoints();
  syncPathViewport();
});
watch(() => editablePath.value?.points.length, (count) => {
  if (pathWorkspace.value && count && selectedPathIndices.value.some(index => index >= count)) {
    pathSelection.value = { index: Math.min(pathSelection.value.index, count - 1), part: 'position' };
  }
});
const curveChannel = ref('sizeX');
const curveChannels = computed(() => {
  const card = selectedEmitter.value;
  if (!card) return [];
  const c = card.curves;
  return [
    { id: 'sizeX', title: c.size.syncAxes ? '大小 / 缩放' : '大小 X / 宽度', curve: c.size.x },
    ...(!c.size.syncAxes ? [{ id: 'sizeY', title: '大小 Y / 高度', curve: c.size.y }] : []),
    { id: 'opacity', title: '不透明度', curve: c.opacity, hardMin: 0, hardMax: 100, valueSuffix: '%' },
    ...(!usesGpu(card) ? [
      { id: 'light', title: '亮度', curve: c.light, hardMin: -1, hardMax: 15 },
      { id: 'roll', title: '滚转角', curve: c.rotation.roll },
      ...(!c.rotation.syncAxes && showRotationAxisCurves(card) ? [
        { id: 'yaw', title: '偏航角', curve: c.rotation.yaw },
        { id: 'pitch', title: '俯仰角', curve: c.rotation.pitch }
      ] : [])
    ] : []),
    ...(card.particle.colorGradientEnabled ? [{
      id: 'color', title: '颜色渐变进度', curve: c.color, hardMin: 0, hardMax: 1,
      colorLow: card.particle.colorStart, colorHigh: card.particle.colorEnd, maxFrames: usesGpu(card) ? 8 : null
    }] : [])
  ];
});
const activeCurveChannel = computed(() => curveChannels.value.find(c => c.id === curveChannel.value) || curveChannels.value[0]);
watch(() => [previewTick.value, pathWorkspace.value, pathEditing.value, pathVisible.value, pathSelection.value, pathAxis.value, pathSnap.value,
  project.value.settings.pathCtrlSnapStep, project.value.settings.pathShiftSnapStep,
  selectedEmitter.value?.bindings, project.value.parameters,
  pathSnapStep.value, pathReferenceAge.value, pathCandidate.value, pathDraft.value, editablePath.value, emitterMotionWorkspace.value, selectedEmitter.value?.id], syncPathViewport, { deep: true });
const selectedQueue = computed(() => project.value.commandQueues.find((queue) => queue.id === project.value.selectedQueueId) || project.value.commandQueues[0] || null);
const kotlinOutput = computed(() => {
  try {
    return generateEmitterKotlin(project.value);
  } catch (error) {
    const message = String(error?.message || error || '未知错误');
    return `// Kotlin 代码生成失败\n${message.split('\n').map((line) => `// ${line}`).join('\n')}`;
  }
});
const highlightedKotlinOutput = computed(() => highlightKotlin(kotlinOutput.value));
const hasEnabledFluidFlowForce = computed(() => project.value.forceCommands.some((command) => (
  command?.enabled !== false && command.force?.type === 'FluidFlow'
)));
const previewInterpolationMs = computed(() => {
  if (!project.value.playing) return 0;
  const ticksPerSecond = Math.max(1, Number(project.value.ticksPerSecond || 20));
  const updateRate = Math.min(ticksPerSecond, MAX_PREVIEW_UPDATES_PER_SECOND);
  return Math.max(16, 1000 / updateRate);
});
const workspaceStyle = computed(() => ({
  '--viewport-toolbar-opacity': `${project.value.settings.viewportToolbarOpacity}%`,
  '--dock-width': `${dockWidth.value}px`,
  '--object-width': `${objectWidth.value}px`
}));
const hasVisibleAutocomplete = computed(() => visibleAutocompleteIds.value.size > 0);

function setGeneratorAutocompleteVisibility(id, visible) {
  const current = visibleAutocompleteIds.value;
  if (current.has(id) === visible) return;
  const next = new Set(current);
  if (visible) next.add(id);
  else next.delete(id);
  visibleAutocompleteIds.value = next;
}
const bindableRefs = computed(() => collectGeneratorValueEntries(project.value.parameters).map(({ scope, value: item }) => ({
  name: item.name,
  type: item.type,
  kind: scope === 'constant' ? 'constant' : 'variable',
  label: `${item.name} : ${item.type}${scope === 'constant' ? ' const' : ''}`,
  detail: `${item.type}${scope === 'constant' ? ' const' : ''}`
})));
const bindingResolver = computed(() => createGeneratorBindingResolver(project.value.parameters));
const doTickCompletions = computed(() => buildGeneratorExpressionCompletions(project.value.parameters, { statements: true }));
const doTickValidationMessage = computed(() => {
  const source = project.value.doTick?.source || '';
  if (isLikelyIncompleteGeneratorExpression(source)) return '';
  const typed = analyzeGeneratorDoTick(source, project.value.parameters, {
    context: { tick: 0, progress: 0 }
  });
  if (typed.handled) return typed.valid ? '' : typed.message;
  if (typed.fallbackSafe !== true) {
    return typed.message || '复杂 doTick 无法可靠转换为 Kotlin';
  }
  return validateGeneratorExpression(
    source,
    [...bindableRefs.value.map((item) => item.name), 'progress'],
    {
      statements: true,
      mutableNames: project.value.parameters.variables.map((item) => item.name)
    }
  ).message;
});
const vectorBindingModes = [
  { id: 'constant', label: '常量' },
  { id: 'independent', label: '独立变量' },
  { id: 'vector', label: '向量变量' }
];

const BindableField = defineComponent({
  name: 'BindableField',
  props: {
    card: { type: Object, required: true },
    path: { type: String, required: true },
    label: { type: String, required: true },
    valueType: { type: String, default: 'number' },
    inputType: { type: String, default: '' },
    step: { type: [String, Number], default: '0.01' },
    min: { type: [String, Number], default: undefined },
    max: { type: [String, Number], default: undefined },
    list: { type: String, default: '' },
    options: { type: Array, default: () => [] },
    autocompleteOptions: { type: Array, default: () => [] },
    compact: { type: Boolean, default: false }
  },
  setup(props) {
    const draftValue = ref(null);
    watch(
      () => [props.card, props.path, props.valueType],
      () => { draftValue.value = null; },
      { flush: 'sync' }
    );

    function updateValue(next) {
      if (isBindableNumericValueType(props.valueType)) {
        draftValue.value = String(next ?? '');
        return;
      }
      applyBindableSingleInput(props.card, props.path, next, props.valueType);
    }

    function commitValue(next) {
      const value = draftValue.value ?? next;
      applyBindableSingleInput(props.card, props.path, value, props.valueType);
      draftValue.value = null;
    }

    return () => h('label', { class: ['field', 'bindable-field', { compact: props.compact }] }, [
      h('span', props.label),
      renderBindableSingleInput(props.card, props.path, props, {
        draftValue: draftValue.value,
        onUpdate: updateValue,
        onCommit: commitValue
      })
    ]);
  }
});

let autocompleteSequence = 0;

const MinecraftAutocomplete = defineComponent({
  name: 'MinecraftAutocomplete',
  props: {
    modelValue: { type: String, default: '' },
    options: { type: Array, default: () => [] },
    maxItems: { type: Number, default: 10 },
    placeholder: { type: String, default: '' },
    title: { type: String, default: '' },
    expression: { type: Boolean, default: false },
    validationMessage: { type: String, default: '' },
    scrub: { type: Boolean, default: false },
    scrubStep: { type: [String, Number], default: 0.01 },
    scrubMin: { type: [String, Number], default: undefined },
    scrubMax: { type: [String, Number], default: undefined }
  },
  emits: ['update:modelValue', 'commit'],
  setup(props, { emit }) {
    const instanceId = `generator-autocomplete-${++autocompleteSequence}`;
    const listboxId = `${instanceId}-listbox`;
    const validationId = `${instanceId}-validation`;
    const inputRef = ref(null);
    const suggestionRef = ref(null);
    const open = ref(false);
    const composing = ref(false);
    const activeIndex = ref(0);
    const hasExplicitSelection = ref(false);
    const selectionStart = ref(0);
    const selectionEnd = ref(0);
    const suggestionStyle = ref({});
    let trackingSuggestions = false;
    let suggestionWindow = null;
    let scrubState = null;
    let scrubWindow = null;
    let suppressScrubClick = false;
    const activeQuery = computed(() => {
      const value = String(props.modelValue || '');
      if (!props.expression) return value.trim().toLowerCase();
      const cursor = Math.min(value.length, Math.max(0, selectionStart.value));
      return (value.slice(0, cursor).match(/[A-Za-z_][A-Za-z0-9_]*$/)?.[0] || '').toLowerCase();
    });
    const matches = computed(() => {
      const query = activeQuery.value;
      const normalized = props.options
        .map((item) => ({
          id: String(item?.id || `${item?.kind || 'option'}:${item?.value || item?.label || ''}`),
          value: String(item?.value || ''),
          insertText: String(item?.insertText || item?.value || ''),
          label: String(item?.label || item?.value || ''),
          displayText: String(item?.displayText || item?.value || ''),
          detail: String(item?.detail ?? (item?.label !== item?.value ? item?.label || '' : '')),
          kind: String(item?.kind || ''),
          type: String(item?.type || ''),
          cursorOffset: item?.cursorOffset,
          selectionLength: item?.selectionLength,
          memberInsertText: item?.memberInsertText
        }))
        .filter((item) => item.value);
      const filtered = query
        ? normalized.filter((item) => [item.value, item.label, item.displayText, item.detail]
          .some((text) => text.toLowerCase().includes(query)))
        : normalized;
      return filtered
        .sort((a, b) => scoreAutocomplete(a, query) - scoreAutocomplete(b, query) || a.value.localeCompare(b.value))
        .slice(0, Math.min(8, Math.max(1, props.maxItems)));
    });
    const menuVisible = computed(() => open.value && matches.value.length > 0);
    const showValidation = computed(() => Boolean(props.validationMessage) && !menuVisible.value);

    watch(menuVisible, (visible) => {
      setGeneratorAutocompleteVisibility(instanceId, visible);
    }, { immediate: true });

    watch(matches, (items) => {
      if (activeIndex.value >= items.length) activeIndex.value = 0;
      if (open.value) nextTick(updateSuggestionPosition);
    });

    function updateSuggestionPosition() {
      const input = inputRef.value;
      if (!input || typeof window === 'undefined') return;
      const view = input.ownerDocument.defaultView || window;
      const rect = input.getBoundingClientRect();
      const gap = 4;
      const viewportGap = 8;
      const desiredHeight = Math.min(328, Math.max(48, matches.value.length * 40 + 8));
      const availableBelow = view.innerHeight - rect.bottom - viewportGap - gap;
      const availableAbove = rect.top - viewportGap - gap;
      const placeAbove = availableBelow < desiredHeight && availableAbove > availableBelow;
      const maxHeight = Math.max(48, Math.min(desiredHeight, placeAbove ? availableAbove : availableBelow));
      const width = Math.min(
        Math.max(rect.width, 360),
        480,
        view.innerWidth - viewportGap * 2
      );
      const left = Math.min(Math.max(viewportGap, rect.left), view.innerWidth - width - viewportGap);
      suggestionStyle.value = {
        position: 'fixed',
        left: `${left}px`,
        top: `${placeAbove ? Math.max(viewportGap, rect.top - maxHeight - gap) : rect.bottom + gap}px`,
        width: `${width}px`,
        maxWidth: `${view.innerWidth - viewportGap * 2}px`,
        maxHeight: `${maxHeight}px`
      };
    }

    function scrollActiveSuggestion() {
      nextTick(() => {
        const active = suggestionRef.value?.querySelector(`[data-completion-index="${activeIndex.value}"]`);
        active?.scrollIntoView({ block: 'nearest' });
      });
    }

    function startSuggestionTracking() {
      if (trackingSuggestions || typeof window === 'undefined') return;
      trackingSuggestions = true;
      suggestionWindow = inputRef.value?.ownerDocument.defaultView || window;
      suggestionWindow.addEventListener('resize', updateSuggestionPosition);
      suggestionWindow.addEventListener('scroll', updateSuggestionPosition, true);
    }

    function stopSuggestionTracking() {
      if (!trackingSuggestions || typeof window === 'undefined') return;
      trackingSuggestions = false;
      suggestionWindow?.removeEventListener('resize', updateSuggestionPosition);
      suggestionWindow?.removeEventListener('scroll', updateSuggestionPosition, true);
      suggestionWindow = null;
    }

    onBeforeUnmount(() => {
      stopNumericScrubTracking();
      stopSuggestionTracking();
      setGeneratorAutocompleteVisibility(instanceId, false);
    });

    function startNumericScrub(event) {
      const startValue = Number(props.modelValue);
      if (!props.scrub || event.button !== 0 || !Number.isFinite(startValue)) return;
      event.preventDefault();
      event.currentTarget?.setPointerCapture?.(event.pointerId);
      scrubState = {
        startY: event.clientY,
        startValue,
        lastValue: String(props.modelValue),
        active: false
      };
      open.value = false;
      scrubWindow = event.currentTarget?.ownerDocument.defaultView || window;
      scrubWindow.addEventListener('pointermove', moveNumericScrub);
      scrubWindow.addEventListener('pointerup', finishNumericScrub, { once: true });
      scrubWindow.addEventListener('pointercancel', finishNumericScrub, { once: true });
    }

    function moveNumericScrub(event) {
      if (!scrubState) return;
      const verticalPixels = scrubState.startY - event.clientY;
      if (!scrubState.active && Math.abs(verticalPixels) < 3) return;
      scrubState.active = true;
      event.preventDefault();
      (scrubWindow?.document || document).documentElement.classList.add('generator-numeric-scrubbing');
      const scale = event.shiftKey ? 0.1 : (event.ctrlKey || event.metaKey) ? 10 : 1;
      const next = calculateGeneratorNumericScrubValue(scrubState.startValue, verticalPixels, {
        step: props.scrubStep,
        min: props.scrubMin,
        max: props.scrubMax,
        scale
      });
      scrubState.lastValue = String(next);
      emit('update:modelValue', scrubState.lastValue);
    }

    function finishNumericScrub(event) {
      if (!scrubState) return;
      const state = scrubState;
      stopNumericScrubTracking();
      if (!state.active) return;
      event?.preventDefault?.();
      suppressScrubClick = true;
      emit('commit', state.lastValue);
      open.value = false;
    }

    function stopNumericScrubTracking() {
      scrubState = null;
      (scrubWindow?.document || document).documentElement.classList.remove('generator-numeric-scrubbing');
      scrubWindow?.removeEventListener('pointermove', moveNumericScrub);
      scrubWindow?.removeEventListener('pointerup', finishNumericScrub);
      scrubWindow?.removeEventListener('pointercancel', finishNumericScrub);
      scrubWindow = null;
    }

    function update(event) {
      const target = event.target;
      selectionStart.value = Number(target.selectionStart) || 0;
      selectionEnd.value = Number(target.selectionEnd) || selectionStart.value;
      emit('update:modelValue', target.value);
      if (composing.value) {
        open.value = false;
        return;
      }
      activeIndex.value = 0;
      hasExplicitSelection.value = false;
      open.value = true;
      nextTick(updateSuggestionPosition);
    }

    function syncSelection(event) {
      const target = event?.target;
      if (!target) return;
      const nextStart = Number(target.selectionStart) || 0;
      const nextEnd = Number(target.selectionEnd) || nextStart;
      const selectionChanged = nextStart !== selectionStart.value || nextEnd !== selectionEnd.value;
      selectionStart.value = nextStart;
      selectionEnd.value = nextEnd;
      if (event?.type === 'keyup' && ['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      if (selectionChanged) {
        activeIndex.value = 0;
        hasExplicitSelection.value = false;
      }
    }

    function accept(index = activeIndex.value) {
      const item = matches.value[index];
      if (!item) return;
      if (!props.expression) {
        emit('update:modelValue', item.value);
        selectionStart.value = item.value.length;
        selectionEnd.value = item.value.length;
      } else {
        const value = String(props.modelValue ?? '').trim();
        const isNumber = value !== '' && Number.isFinite(Number(value));
        const next = applyGeneratorExpressionCompletion(
          props.modelValue,
          isNumber ? 0 : selectionStart.value,
          isNumber ? String(props.modelValue).length : selectionEnd.value,
          item
        );
        emit('update:modelValue', next.value);
        selectionStart.value = next.selectionStart;
        selectionEnd.value = next.selectionEnd;
        nextTick(() => {
          inputRef.value?.focus();
          inputRef.value?.setSelectionRange(next.selectionStart, next.selectionEnd);
        });
      }
      open.value = false;
      hasExplicitSelection.value = false;
    }

    function move(delta) {
      if (!matches.value.length) return;
      open.value = true;
      activeIndex.value = (activeIndex.value + delta + matches.value.length) % matches.value.length;
      hasExplicitSelection.value = true;
      scrollActiveSuggestion();
    }

    function onKeydown(event) {
      if (composing.value || event.isComposing || event.keyCode === 229) return;
      if ((event.ctrlKey || event.metaKey) && event.code === 'Space') {
        event.preventDefault();
        open.value = true;
        activeIndex.value = 0;
        hasExplicitSelection.value = false;
        nextTick(updateSuggestionPosition);
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        move(1);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        move(-1);
        return;
      }
      if ((event.key === 'Tab' || event.key === 'Enter')
        && open.value
        && matches.value.length
        && (activeQuery.value || hasExplicitSelection.value)) {
        if (!matches.value[activeIndex.value]) return;
        event.preventDefault();
        accept();
        return;
      }
      if (event.key === 'Escape') {
        if (open.value) event.preventDefault();
        open.value = false;
        return;
      }
      if (event.key === 'Enter') {
        emit('commit', event.target.value);
        open.value = false;
      }
    }

    function onCompositionStart() {
      composing.value = true;
      open.value = false;
    }

    function onCompositionEnd(event) {
      composing.value = false;
      update(event);
    }

    return () => h('div', {
      class: ['mc-autocomplete', {
        'mc-autocomplete--invalid': showValidation.value,
        'mc-autocomplete--scrubbable': props.scrub
      }]
    }, [
      h('input', {
        ref: inputRef,
        class: ['input', { invalid: showValidation.value }],
        type: 'text',
        value: props.modelValue,
        placeholder: props.placeholder,
        title: props.title || undefined,
        role: 'combobox',
        'aria-autocomplete': 'list',
        'aria-expanded': String(menuVisible.value),
        'aria-controls': listboxId,
        'aria-activedescendant': menuVisible.value ? `${listboxId}-option-${activeIndex.value}` : undefined,
        'aria-invalid': showValidation.value ? 'true' : undefined,
        'aria-describedby': showValidation.value ? validationId : undefined,
        autocomplete: 'off',
        spellcheck: 'false',
        onInput: update,
        onClick: (event) => {
          if (suppressScrubClick) {
            suppressScrubClick = false;
            event.preventDefault();
            return;
          }
          syncSelection(event);
          if (!composing.value) {
            open.value = true;
            nextTick(updateSuggestionPosition);
          }
        },
        onSelect: syncSelection,
        onKeyup: syncSelection,
        onFocus: (event) => {
          syncSelection(event);
          open.value = true;
          startSuggestionTracking();
          nextTick(updateSuggestionPosition);
        },
        onBlur: (event) => {
          emit('commit', event.target.value);
          window.setTimeout(() => {
            open.value = false;
            stopSuggestionTracking();
          }, 100);
        },
        onCompositionstart: onCompositionStart,
        onCompositionend: onCompositionEnd,
        onDragstart: (event) => props.scrub && event.preventDefault(),
        onKeydown
      }),
      props.scrub
        ? h('div', {
          class: 'mc-autocomplete-stepper',
          role: 'presentation',
          'aria-hidden': 'true',
          onPointerdown: startNumericScrub,
          onPointerup: finishNumericScrub,
          onPointercancel: finishNumericScrub,
          onContextmenu: (event) => event.preventDefault()
        }, [
          h('span', { class: 'mc-autocomplete-step mc-autocomplete-step--up' }, [
            h('svg', { viewBox: '0 0 12 12', 'aria-hidden': 'true' }, [h('path', { d: 'm2.2 7.6 3.8-3.8 3.8 3.8' })])
          ]),
          h('span', { class: 'mc-autocomplete-step mc-autocomplete-step--down' }, [
            h('svg', { viewBox: '0 0 12 12', 'aria-hidden': 'true' }, [h('path', { d: 'm2.2 4.4 3.8 3.8 3.8-3.8' })])
          ])
        ])
        : null,
      menuVisible.value
        ? h(Teleport, { to: inputRef.value?.ownerDocument.body || document.body }, [h('div', {
          ref: suggestionRef,
          id: listboxId,
          class: ['mc-suggestions', 'generator-autocomplete-listbox'],
          role: 'listbox',
          'aria-label': '代码补全',
          style: suggestionStyle.value
        }, matches.value.map((item, index) => h('button', {
          key: `${item.id}:${index}`,
          id: `${listboxId}-option-${index}`,
          type: 'button',
          class: ['mc-suggestion', { active: index === activeIndex.value }],
          role: 'option',
          tabindex: '-1',
          'aria-selected': String(index === activeIndex.value),
          'data-completion-index': String(index),
          onMouseenter: () => {
            activeIndex.value = index;
            hasExplicitSelection.value = true;
          },
          onMousedown: (event) => {
            event.preventDefault();
            accept(index);
          }
        }, [
          h('span', { class: 'mc-suggestion-main' }, item.displayText),
          item.detail || item.type || item.kind
            ? h('span', { class: 'mc-suggestion-meta' }, [
              item.type || item.kind
                ? h('span', { class: 'mc-suggestion-kind' }, item.type || item.kind)
                : null,
              item.detail ? h('span', { class: 'mc-suggestion-label' }, item.detail) : null
            ])
            : null
        ])))])
        : null,
      showValidation.value
        ? h('div', { id: validationId, class: 'binding-validation', role: 'alert' }, props.validationMessage)
        : null
    ]);
  }
});

const BindableVector = defineComponent({
  name: 'BindableVector',
  props: {
    card: { type: Object, required: true },
    path: { type: String, required: true },
    label: { type: String, required: true },
    valueType: { type: String, default: 'vector' },
    step: { type: [String, Number], default: '0.01' },
    min: { type: [String, Number], default: undefined }
  },
  setup(props) {
    const axes = [
      { key: 'x', label: 'X' },
      { key: 'y', label: 'Y' },
      { key: 'z', label: 'Z' }
    ];
    const drafts = ref({});
    watch(
      () => [props.card, props.path, getBindingMode(props.card, props.path)],
      () => { drafts.value = {}; },
      { flush: 'sync' }
    );

    function updateAxisDraft(axis, value) {
      drafts.value = { ...drafts.value, [axis]: String(value ?? '') };
    }

    function commitAxisDraft(axis, value) {
      const draft = Object.prototype.hasOwnProperty.call(drafts.value, axis)
        ? drafts.value[axis]
        : value;
      setPath(props.card, `${props.path}.${axis}`, coerceBindableNumericInput(draft, 'number'));
      const nextDrafts = { ...drafts.value };
      delete nextDrafts[axis];
      drafts.value = nextDrafts;
    }

    return () => {
      const mode = getBindingMode(props.card, props.path);
      const axisGridStyle = {
        display: 'grid',
        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
        gap: '8px',
        minWidth: '0'
      };
      const controls = mode === 'constant'
        ? h('div', { class: 'bindable-axis-grid', style: axisGridStyle }, axes.map((axis) => renderAxisNumberInput(props.card, props.path, axis, {
          step: props.step,
          min: props.min
        }, {
          hasDraft: Object.prototype.hasOwnProperty.call(drafts.value, axis.key),
          draftValue: drafts.value[axis.key],
          onUpdate: (value) => updateAxisDraft(axis.key, value),
          onCommit: (value) => commitAxisDraft(axis.key, value)
        })))
        : mode === 'independent'
          ? h('div', { class: 'bindable-axis-grid', style: axisGridStyle }, axes.map((axis) => renderAxisExpressionInput(
            props.card,
            `${props.path}.${axis.key}`,
            axis
          )))
          : h('div', { class: 'bindable-single-expression' }, [
            renderBindingExpressionInput(props.card, props.path, props.valueType, '整体变量')
          ]);
      return h('div', { class: ['bindable-vector-row', `bindable-vector-row--${mode}`] }, [
        h('span', { class: 'vector-label' }, props.label),
        h('div', { class: 'bindable-vector-grid' }, [
          h('div', { class: 'bindable-vector-head' }, [
            h('span', { class: 'vector-kind' }, props.valueType === 'relative' ? '空间点' : 'Vec3'),
            renderModeSegment(props.card, props.path, mode)
          ]),
          controls
        ])
      ]);
    };
  }
});

const BindableColorVector = defineComponent({
  name: 'BindableColorVector',
  props: {
    card: { type: Object, required: true },
    path: { type: String, required: true },
    label: { type: String, required: true },
    inlineControls: Boolean
  },
  setup(props) {
    const draftColorHex = ref('');
    const axes = [
      { key: 'r', label: 'R' },
      { key: 'g', label: 'G' },
      { key: 'b', label: 'B' }
    ];
    watch(
      () => [props.card, props.path, getBindingMode(props.card, props.path)],
      () => { draftColorHex.value = ''; },
      { flush: 'sync' }
    );

    function updateColorDraft(value) {
      draftColorHex.value = colorHexValueFromInput(value);
    }

    function commitColorDraft(value) {
      const next = colorHexValueFromInput(draftColorHex.value || value);
      draftColorHex.value = '';
      if (next !== colorHexValue(props.card, props.path)) setPath(props.card, props.path, next);
    }

    return () => {
      const mode = getBindingMode(props.card, props.path);
      const axisGridStyle = {
        display: 'grid',
        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
        gap: '8px',
        minWidth: '0'
      };
      const colorInputs = (mode === 'constant' || (props.inlineControls && mode === 'independent')) ? h('div', { class: 'color-main-row' }, [
        h('input', {
          class: 'input color-picker-input',
          type: 'color',
          value: draftColorHex.value || colorHexValue(props.card, props.path),
          title: '调色板',
          onInput: (event) => updateColorDraft(event.target.value),
          onChange: (event) => commitColorDraft(event.target.value),
          onBlur: (event) => commitColorDraft(event.target.value)
        }),
        h('input', {
          class: 'input color-text-input',
          type: 'text',
          value: colorTextValue(props.card, props.path),
          title: mode === 'independent' ? '未绑定通道的默认颜色' : undefined,
          placeholder: '255, 128, 0 / 0xFF8000',
          spellcheck: 'false',
          onChange: (event) => applyColorText(props.card, props.path, event.target.value)
        })
      ]) : null;
      const controls = mode === 'constant'
        ? (!props.inlineControls && h('div', { class: 'bindable-color-constant' }, [
          colorInputs,
          h('div', { class: 'color-channel-grid' }, axes.map((axis) => h('label', { key: axis.key, class: 'axis-number color-channel-number' }, [
            h('span', { class: 'axis-chip' }, axis.label),
            h(NumericInput, {
              modelValue: colorChannelValue(props.card, props.path, axis.key),
              min: 0,
              max: 255,
              step: 1,
              integer: true,
              scrub: !getBinding(props.card, `${props.path}.${axis.key}`),
              'onUpdate:modelValue': (next) => updateColorChannel(props.card, props.path, axis.key, next),
              onCommit: (next) => updateColorChannel(props.card, props.path, axis.key, next)
            })
          ])))
        ]))
        : mode === 'independent'
          ? h('div', { class: 'bindable-axis-grid', style: axisGridStyle }, axes.map((axis) => renderAxisExpressionInput(
            props.card,
            `${props.path}.${axis.key}`,
            axis
          )))
          : h('div', { class: 'bindable-single-expression' }, [
            renderBindingExpressionInput(props.card, props.path, 'color', 'RGB 向量变量')
          ]);
      return h('div', { class: ['bindable-vector-row', 'bindable-color-vector-row', `bindable-vector-row--${mode}`, {
        'appearance-color-row': props.inlineControls
      }] }, [
        h('span', { class: 'vector-label' }, props.label),
        h('div', { class: 'bindable-vector-grid' }, [
          h('div', { class: props.inlineControls ? 'appearance-color-head' : 'bindable-vector-head' }, [
            props.inlineControls ? colorInputs : h('span', { class: 'vector-kind' }, '颜色'),
            renderModeSegment(props.card, props.path, mode)
          ]),
          controls
        ])
      ]);
    };
  }
});

const EmitterSpecificFields = defineComponent({
  name: 'EmitterSpecificFields',
  props: { card: { type: Object, required: true } },
  setup(props) {
    const field = (label, path, attrs = {}) => h(BindableField, {
      card: props.card,
      label,
      path,
      valueType: attrs.valueType || 'number',
      step: attrs.step || '0.1',
      min: attrs.min,
      compact: true
    });
    const vector = (label, base, attrs = {}) => h(BindableVector, {
      card: props.card,
      label,
      path: base,
      valueType: attrs.valueType || 'relative',
      step: attrs.step || '0.1',
      min: attrs.min
    });
    return () => {
      const type = props.card.emitter.type;
      if (type === 'points_builder') {
        const pointCount = pointsBuilderCount(props.card);
        return h('div', { class: 'field builder-link' }, [
          h('span', 'PointsBuilder'),
          h('div', { class: 'builder-actions' }, [
            h('button', {
              class: 'btn small primary',
              type: 'button',
              onClick: () => openEmitterPointsBuilder(props.card)
            }, '编辑 PointsBuilder'),
            h('span', { class: 'sub' }, `节点 ${pointsBuilderNodeCount(props.card)} / 预览点 ${pointCount}`)
          ])
        ]);
      }
      if (type === 'box') {
        return h('div', { class: 'field-pack' }, [
          h('div', { class: 'grid4' }, [
            field('盒体 X', 'emitter.box.x'),
            field('盒体 Y', 'emitter.box.y'),
            field('盒体 Z', 'emitter.box.z'),
            h('label', { class: 'field' }, [
              h('span', '仅表面'),
              h('select', {
                class: 'input',
                value: String(props.card.emitter.box.surface),
                onChange: (event) => { props.card.emitter.box.surface = event.target.value === 'true'; }
              }, [h('option', { value: 'false' }, '否'), h('option', { value: 'true' }, '是')])
            ])
          ])
        ]);
      }
      if (type === 'sphere') return h('div', { class: 'compact-field-grid' }, [field('半径', 'emitter.sphere.r')]);
      if (type === 'sphere_surface') return h('div', { class: 'compact-field-grid' }, [field('球面半径', 'emitter.sphereSurface.r')]);
      if (type === 'line') return h('div', { class: 'field-pack' }, [field('步长', 'emitter.line.step'), vector('方向', 'emitter.line.dir')]);
      if (type === 'circle') return h('div', { class: 'field-pack' }, [field('半径', 'emitter.circle.r'), vector('法线轴', 'emitter.circle.axis')]);
      if (type === 'ring') return h('div', { class: 'field-pack' }, [h('div', { class: 'grid2' }, [field('半径', 'emitter.ring.r'), field('厚度', 'emitter.ring.thickness')]), vector('法线轴', 'emitter.ring.axis')]);
      if (type === 'arc') return h('div', { class: 'field-pack' }, [h('div', { class: 'grid4' }, [field('半径', 'emitter.arc.r'), field('起始角', 'emitter.arc.start'), field('结束角', 'emitter.arc.end'), field('整体旋转', 'emitter.arc.rotate')]), vector('法线轴', 'emitter.arc.axis')]);
      if (type === 'spiral') return h('div', { class: 'field-pack' }, [h('div', { class: 'grid4' }, [field('起始半径', 'emitter.spiral.startR'), field('结束半径', 'emitter.spiral.endR'), field('高度', 'emitter.spiral.height'), field('旋转速度', 'emitter.spiral.rotateSpeed')]), h('div', { class: 'grid2' }, [field('半径偏置', 'emitter.spiral.rBias'), field('高度偏置', 'emitter.spiral.hBias')]), vector('轴', 'emitter.spiral.axis')]);
      return h('div', { class: 'field-pack empty-state' }, '点发射器只使用世界偏移。');
    };
  }
});

function getPath(target, path) {
  return String(path).split('.').reduce((obj, key) => obj?.[key], target);
}

function setPath(target, path, value) {
  const parts = String(path).split('.');
  const last = parts.pop();
  const parent = parts.reduce((obj, key) => obj?.[key], target);
  if (parent && last) parent[last] = value;
}

function renderBindableSingleInput(card, path, props, inputState = {}) {
  if (props.valueType === 'none' || props.options?.length) {
    return renderValueInput(card, path, props);
  }
  const storedValue = getBinding(card, path) || formatBindableSingleValue(getPath(card, path), props.valueType);
  const value = inputState.draftValue ?? storedValue;
  const scrub = isBindableNumericValueType(props.valueType)
    && !getBinding(card, path)
    && Number.isFinite(Number(value));
  const options = [
    ...(props.autocompleteOptions || []),
    ...bindingOptions(props.valueType).map((item) => ({
      id: `${item.kind}:${item.name}`,
      kind: item.kind,
      type: item.type,
      value: item.name,
      label: item.name,
      displayText: item.name,
      detail: item.detail
    })),
    ...(['number', 'int', 'long', 'float'].includes(props.valueType)
      ? buildGeneratorExpressionCompletions(project.value.parameters, {
        expectedType: generatorBindingType(props.valueType)
      }).map(toExpressionAutocompleteOption)
      : [])
  ];
  const scrubStep = ['int', 'long'].includes(props.valueType)
    ? Math.max(Number(props.step) || 1, 1)
    : props.step;
  return h(MinecraftAutocomplete, {
    class: 'bindable-single-input',
    modelValue: value,
    options,
    maxItems: 10,
    placeholder: props.valueType === 'string' ? '值 / 变量' : '数值 / 表达式',
    title: '输入常量、变量或表达式',
    expression: ['number', 'int', 'long', 'float'].includes(props.valueType),
    validationMessage: bindingValidationMessage(card, path, props.valueType),
    scrub,
    scrubStep,
    scrubMin: props.min,
    scrubMax: props.max,
    'onUpdate:modelValue': inputState.onUpdate
      || ((next) => applyBindableSingleInput(card, path, next, props.valueType)),
    onCommit: inputState.onCommit
      || ((next) => applyBindableSingleInput(card, path, next, props.valueType))
  });
}

function formatBindableSingleValue(value, valueType = 'number') {
  if (valueType === 'boolean') return value === true ? 'true' : 'false';
  return String(value ?? '');
}

function applyBindableSingleInput(card, path, value, valueType = 'number') {
  const text = String(value ?? '').trim();
  if (!text) {
    setBinding(card, path, '');
    if (valueType === 'string') setPath(card, path, '');
    return;
  }
  if (valueType === 'string') {
    const matchedBinding = bindingOptions('string').find((item) => item.name === text);
    if (matchedBinding) {
      setBinding(card, path, text);
    } else {
      setBinding(card, path, '');
      setPath(card, path, text);
    }
    return;
  }
  if (valueType === 'boolean') {
    if (/^(true|false)$/i.test(text)) {
      setBinding(card, path, '');
      setPath(card, path, /^true$/i.test(text));
    } else {
      setBinding(card, path, text);
    }
    return;
  }
  if (['number', 'int', 'long', 'float'].includes(valueType)) {
    const numeric = Number(text);
    if (Number.isFinite(numeric)) {
      setBinding(card, path, '');
      setPath(card, path, coerceBindableNumericInput(text, valueType));
    } else {
      setBinding(card, path, text);
    }
    return;
  }
  setBinding(card, path, text);
}

function isBindableNumericValueType(valueType) {
  return ['number', 'int', 'long', 'float'].includes(valueType);
}

function coerceBindableNumericInput(value, valueType = 'number') {
  const text = String(value ?? '').trim();
  const numeric = Number(text);
  return valueType === 'int' || valueType === 'long' ? Math.trunc(numeric) : numeric;
}

function renderValueInput(card, path, props) {
  const value = getPath(card, path);
  if (props.options?.length) {
    return h('select', {
      class: 'input',
      value,
      onChange: (event) => setPath(card, path, coerceBindableInputValue(event.target.value, props.valueType))
    }, props.options.map((option) => h('option', { value: option.value }, option.label)));
  }
  const inputType = props.inputType || (props.valueType === 'color' ? 'color' : props.valueType === 'string' ? 'text' : 'number');
  if (inputType === 'text' && props.autocompleteOptions?.length) {
    return h(MinecraftAutocomplete, {
      modelValue: String(value || ''),
      options: props.autocompleteOptions,
      maxItems: 10,
      'onUpdate:modelValue': (next) => setPath(card, path, coerceBindableInputValue(next, props.valueType))
    });
  }
  if (['number', 'int', 'long', 'float'].includes(props.valueType) && inputType !== 'color') {
    const numericStep = ['int', 'long'].includes(props.valueType)
      ? Math.max(Number(props.step) || 1, 1)
      : (props.step || 0.01);
    return h(NumericInput, {
      class: 'bindable-number-input',
      modelValue: value,
      step: numericStep,
      min: props.min,
      max: props.max,
      integer: props.valueType === 'int' || props.valueType === 'long',
      long: props.valueType === 'long',
      scrub: true,
      'onUpdate:modelValue': (next) => setPath(card, path, coerceBindableInputValue(next, props.valueType)),
      onCommit: (next) => setPath(card, path, coerceBindableInputValue(next, props.valueType))
    });
  }
  return h('input', {
    class: ['input', { 'color-input': inputType === 'color' }],
    type: inputType,
    inputmode: props.valueType === 'number' || props.valueType === 'int' ? 'decimal' : undefined,
    step: props.step,
    min: props.min,
    max: props.max,
    list: props.list || undefined,
    value,
    onInput: (event) => setPath(card, path, coerceBindableInputValue(event.target.value, props.valueType))
  });
}

function renderBindingSelect(card, path, valueType, emptyLabel = '变量') {
  return renderBindingExpressionInput(card, path, valueType, emptyLabel);
}

function bindingOptions(valueType = 'number') {
  return filterGeneratorBindingsByType(bindableRefs.value, valueType);
}

function expressionBindingOptions(card, path, valueType = 'number') {
  const expectedType = generatorBindingType(valueType);
  const raw = getBinding(card, path);
  const numericTypes = new Set(['Int', 'Long', 'Float', 'Double']);
  const vectorTypes = new Set(['Vec3', 'RelativeLocation', 'Vector3f']);
  const activeDelimiter = String(raw).match(/([,(+\-*/])\s*[A-Za-z_0-9.]*$/)?.[1] || '';
  const vectorNumericOperand = vectorTypes.has(expectedType) && ['(', ',', '*', '/'].includes(activeDelimiter);
  const allowedTypes = vectorNumericOperand
    ? numericTypes
    : numericTypes.has(expectedType) && activeDelimiter
      ? numericOperandTypes(expectedType)
      : new Set([expectedType]);
  const startsNewExpression = /^\s*[A-Za-z_][A-Za-z0-9_]*\s*$/.test(raw) || !String(raw).trim();
  const candidates = startsNewExpression && vectorTypes.has(expectedType)
    ? bindingOptions(valueType)
    : bindableRefs.value.filter((item) => allowedTypes.has(item.type));
  const refs = candidates
    .map((item) => ({
      id: `${item.kind}:${item.name}`,
      kind: item.kind,
      type: item.type,
      value: item.name,
      insertText: item.name,
      displayText: item.name,
      detail: item.detail
    }));
  const relativeConversions = expectedType === 'Vec3' && startsNewExpression
    ? buildRelativeVec3Completions(bindableRefs.value)
    : [];
  const snippets = [
    ...buildGeneratorExpressionCompletions(project.value.parameters, {
      expectedType: vectorNumericOperand ? 'Double' : expectedType
    })
  ]
    .filter((item) => startsNewExpression || !item.label.startsWith('RelativeLocation('))
    .map(toExpressionAutocompleteOption);
  const seen = new Set();
  return [...refs, ...relativeConversions, ...snippets].filter((item) => {
    const key = `${item.value}|${item.insertText || item.value}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function numericOperandTypes(expectedType) {
  if (expectedType === 'Int') return new Set(['Int']);
  if (expectedType === 'Long') return new Set(['Long']);
  if (expectedType === 'Float') return new Set(['Float']);
  return new Set(['Int', 'Double']);
}

function buildRelativeVec3Completions(refs) {
  const relatives = refs.filter((item) => item.type === 'RelativeLocation');
  const vectors = refs.filter((item) => item.type === 'Vec3');
  return relatives.flatMap((relative) => {
    const targets = vectors.length ? vectors : [{ name: 'Vec3(0.0, 0.0, 0.0)' }];
    return targets.map((vector) => ({
      id: `conversion:${relative.name}:${vector.name}`,
      kind: 'conversion',
      type: 'Vec3',
      value: `${relative.name} + ${vector.name}`,
      insertText: `${relative.name} + ${vector.name}`,
      displayText: `${relative.name} + ${vector.name}`,
      detail: 'RelativeLocation -> Vec3',
      cursorOffset: vectors.length ? undefined : relative.name.length + 8,
      selectionLength: vectors.length ? undefined : 3
    }));
  });
}

function toExpressionAutocompleteOption(item) {
  return {
    id: item.id,
    kind: item.kind,
    type: item.type,
    signature: item.signature,
    value: item.insertText || item.label,
    insertText: item.insertText || item.label,
    label: item.label,
    displayText: item.label,
    detail: item.detail || '',
    cursorOffset: item.cursorOffset,
    selectionLength: item.selectionLength,
    memberInsertText: item.memberInsertText
  };
}

function bindingValidationMessage(card, path, valueType) {
  const raw = getBinding(card, path);
  if (!raw || isLikelyIncompleteGeneratorExpression(raw)) return '';
  const expectedType = generatorBindingType(valueType);
  if (!expectedType) return '';
  const binding = bindingResolver.value.resolve(card?.bindings, path, expectedType);
  if (binding.status === 'missing') return `未找到变量 ${binding.name}`;
  if (binding.status === 'type_mismatch') {
    return binding.message || `${binding.name} 类型是 ${binding.type || '未知'}，需要 ${expectedType}`;
  }
  if (binding.status === 'invalid_expression') return binding.message || '表达式无效';
  return '';
}

function getBinding(card, path) {
  return String(card?.bindings?.[path] || '');
}

function setBinding(card, path, value) {
  if (!card.bindings || typeof card.bindings !== 'object') card.bindings = {};
  const next = String(value || '').trim();
  if (next) card.bindings[path] = next;
  else delete card.bindings[path];
}

function renderBindingExpressionInput(card, path, valueType, placeholder = '变量') {
  if (valueType === 'none') return null;
  return h(MinecraftAutocomplete, {
    class: 'binding-expression',
    modelValue: getBinding(card, path),
    options: expressionBindingOptions(card, path, valueType),
    maxItems: 10,
    placeholder,
    title: '绑定变量或常量',
    expression: true,
    validationMessage: bindingValidationMessage(card, path, valueType),
    'onUpdate:modelValue': (next) => setBinding(card, path, next)
  });
}

function renderAxisExpressionInput(card, path, axis) {
  return h('label', { key: axis.key, class: 'axis-expression' }, [
    h('span', { class: 'axis-chip' }, axis.label),
    h(MinecraftAutocomplete, {
      class: 'binding-expression',
      modelValue: getBinding(card, path),
      options: expressionBindingOptions(card, path, 'number'),
      maxItems: 10,
      placeholder: axis.label,
      title: '绑定变量或常量',
      expression: true,
      validationMessage: bindingValidationMessage(card, path, 'number'),
      'onUpdate:modelValue': (next) => setBinding(card, path, next)
    })
  ]);
}

function renderAxisNumberInput(card, basePath, axis, attrs = {}, inputState = {}) {
  const path = `${basePath}.${axis.key}`;
  const currentValue = inputState.hasDraft ? inputState.draftValue : getPath(card, path);
  /* Compatibility note for the pre-component input contract:
   * value: inputState.hasDraft ? inputState.draftValue : getPath(card, path), onInput: (event) => inputState.onUpdate?.(event.target.value), onBlur: commit, onKeydown: (event) => { if (event.key !== 'Enter') return; }
   */
  return h('label', { key: axis.key, class: 'axis-number' }, [
    h('span', { class: 'axis-chip' }, axis.label),
    h(NumericInput, {
      modelValue: currentValue,
      step: attrs.step || '0.01',
      min: attrs.min,
      scrub: !getBinding(card, path),
      'onUpdate:modelValue': (next) => {
        if (inputState.onUpdate) inputState.onUpdate(next);
        else if (next !== '' && Number.isFinite(Number(next))) setPath(card, path, Number(next));
      },
      onCommit: (next) => {
        if (inputState.onCommit) inputState.onCommit(next);
        else setPath(card, path, coerceBindableInputValue(next, 'number'));
      }
    })
  ]);
}

function renderModeSegment(card, path, currentMode) {
  return h(CustomSelect, {
    class: 'input mode-select',
    modelValue: currentMode,
    'aria-label': '参数类型',
    'onUpdate:modelValue': (value) => setBindingMode(card, path, value)
  }, () => vectorBindingModes.map((mode) => h('option', {
    key: mode.id,
    value: mode.id
  }, mode.label)));
}

function getBindingMode(card, path) {
  const explicit = String(card?.bindingModes?.[path] || '').trim();
  if (vectorBindingModes.some((mode) => mode.id === explicit)) return explicit;
  if (getBinding(card, path)) return 'vector';
  if (['x', 'y', 'z', 'r', 'g', 'b'].some((axis) => getBinding(card, `${path}.${axis}`))) return 'independent';
  return 'constant';
}

function setBindingMode(card, path, mode) {
  if (!card.bindingModes || typeof card.bindingModes !== 'object') card.bindingModes = {};
  if (mode === 'constant') delete card.bindingModes[path];
  else card.bindingModes[path] = mode;
  if (mode === 'constant') {
    clearBindings(card, [path, ...['x', 'y', 'z', 'r', 'g', 'b'].map((axis) => `${path}.${axis}`)]);
  } else if (mode === 'independent') {
    clearBindings(card, [path]);
  } else if (mode === 'vector') {
    clearBindings(card, ['x', 'y', 'z', 'r', 'g', 'b'].map((axis) => `${path}.${axis}`));
  }
}

function clearBindings(card, paths) {
  if (!card?.bindings || typeof card.bindings !== 'object') return;
  paths.forEach((path) => { delete card.bindings[path]; });
}

function colorHexValue(card, path) {
  const value = String(getPath(card, path) || '');
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value;
  const rgb = hexToRgb(value);
  return rgbToHex(rgb.r, rgb.g, rgb.b);
}

function colorHexValueFromInput(value) {
  const text = String(value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(text) ? text : '#ffffff';
}

function colorTextValue(card, path) {
  const rgb = hexToRgb(getPath(card, path));
  return `${Math.round(rgb.r)}, ${Math.round(rgb.g)}, ${Math.round(rgb.b)}`;
}

function colorChannelValue(card, path, channel) {
  return Math.round(hexToRgb(getPath(card, path))[channel] || 0);
}

function updateColorChannel(card, path, channel, value) {
  const rgb = hexToRgb(getPath(card, path));
  rgb[channel] = clampNumber(value, 0, 255, rgb[channel] || 0);
  setPath(card, path, rgbToHex(rgb.r, rgb.g, rgb.b));
}

function applyColorText(card, path, value) {
  const parsed = parseColorInput(value);
  if (!parsed) return;
  setPath(card, path, rgbToHex(parsed.r, parsed.g, parsed.b));
}

function parseColorInput(value) {
  const text = String(value || '').trim();
  const hex = text.match(/^(?:#|0x)?([0-9a-fA-F]{6})$/);
  if (hex) return hexToRgb(`#${hex[1]}`);
  const numbers = text
    .replace(/^rgba?\(/i, '')
    .replace(/\)$/g, '')
    .split(/[,\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (numbers.length < 3) return null;
  return {
    r: clampNumber(numbers[0], 0, 255, 255),
    g: clampNumber(numbers[1], 0, 255, 255),
    b: clampNumber(numbers[2], 0, 255, 255)
  };
}

function coerceBindableInputValue(value, valueType = 'number') {
  if (valueType === 'string' || valueType === 'color') return String(value || '');
  if (valueType === 'boolean') return value === true || value === 'true';
  if (valueType === 'int') {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.trunc(numeric) : 0;
  }
  if (valueType === 'number') {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : 0;
  }
  return value;
}

function scoreAutocomplete(item, query) {
  if (!query) return 0;
  const value = item.value.toLowerCase();
  const label = item.label.toLowerCase();
  const displayText = item.displayText.toLowerCase();
  if (value === query) return 0;
  if (value.startsWith(query)) return 1;
  if (displayText.startsWith(query) || label.startsWith(query)) return 2;
  if (value.includes(query)) return 3;
  return 4;
}

function addProjectVariable() {
  project.value.parameters.variables.push(createGeneratorVariable({
    name: `var${project.value.parameters.variables.length + 1}`,
    type: 'Double',
    value: 0
  }));
}

function removeProjectVariable(id) {
  removeProjectParameter(project.value.parameters.variables, id);
}

function addProjectConstant() {
  project.value.parameters.constants.push(createGeneratorConstant({
    name: `const${project.value.parameters.constants.length + 1}`,
    type: 'Double',
    value: 0
  }));
}

function removeProjectConstant(id) {
  removeProjectParameter(project.value.parameters.constants, id);
}

function removeProjectParameter(list, id) {
  const index = list.findIndex((item) => item.id === id);
  if (index >= 0) list.splice(index, 1);
}

function syncParameterType(item) {
  if (!item) return;
  item.value = defaultParameterValue(item.type);
  if (item.automation) {
    item.automation.enabled = false;
    item.automation.targetMin = Number(item.value) || 0;
    item.automation.targetMax = Number(item.value) || 0;
  }
  if (item.type !== 'Vector3f') delete item.colorMode;
}

function isNumericVariable(item) {
  return ['Int', 'Long', 'Float', 'Double'].includes(item?.type);
}

function automationSourceVariables(target) {
  return project.value.parameters.variables.filter((item) => item !== target && isNumericVariable(item));
}

function updateParameterName(item, event) {
  if (!item) return;
  const next = filterGeneratorValueNameInput(event?.target?.value);
  item.name = next;
  if (event?.target && event.target.value !== next) event.target.value = next;
}

function defaultParameterValue(type) {
  if (type === 'Boolean') return false;
  if (type === 'String') return '';
  if (type === 'Vec3') return 'Vec3(0.0, 0.0, 0.0)';
  if (type === 'RelativeLocation') return 'RelativeLocation(0.0, 0.0, 0.0)';
  if (type === 'Vector3f') return 'Vector3f(1.0F, 1.0F, 1.0F)';
  if (type === 'Long') return '0';
  return 0;
}

function ensureBuilderState(card) {
  if (!card.emitter.builderState) card.emitter.builderState = createGeneratorProject().emitters[0].emitter.builderState;
  return card.emitter.builderState;
}

function pointsBuilderCount(card) {
  try {
    return evaluatePointsProject(ensureBuilderState(card), { parameters: project.value.parameters }).length;
  } catch {
    return 0;
  }
}

function pointsBuilderNodeCount(card) {
  const nodes = getProjectNodes(ensureBuilderState(card));
  let total = 0;
  const walk = (list) => {
    (list || []).forEach((node) => {
      if (!node) return;
      total += 1;
      if (Array.isArray(node.children)) walk(node.children);
    });
  };
  walk(nodes);
  return total;
}

function openEmitterPointsBuilder(card) {
  if (!card) return;
  project.value.selectedEmitterId = card.id;
  ensureBuilderState(card);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(project.value));
  } catch {
    // ignore storage quota errors
  }
  router.push({
    name: 'generator-pointsbuilder',
    query: {
      emitterId: card.id,
      projectId: indexedProjectId(),
      projectType: route.query.projectType || 'generator',
      workspaceProject: route.query.workspaceProject
    }
  });
}

function loadSavedProject() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

watch(project, (next) => {
  const suppressAutoSave = suppressNextProjectAutoSave;
  suppressNextProjectAutoSave = false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  syncPreviewPoints();
  const document = effectDocument(next);
  if (document !== lastPreviewDocument) {
    const refreshPath = canRefreshPathPreview(lastPreviewDocument, document);
    const previous = JSON.parse(lastPreviewDocument);
    const pausedScaleEdit = !next.playing && isPreviewScaleEdit(lastPreviewDocument, document);
    const motionChanged = next.deathRespawn?.enabled && !refreshPath
      && JSON.stringify(previous.emitters.map(card => card.previewMotion))
        !== JSON.stringify(next.emitters.map(card => card.previewMotion));
    const interpolationChanged = JSON.stringify(previous.interpolator) !== JSON.stringify(next.interpolator);
    const collisionBlocksChanged = JSON.stringify(previous.previewCollisionBlocks) !== JSON.stringify(next.previewCollisionBlocks);
    lastPreviewDocument = document;
    if (!pathTransaction) {
      if (refreshPath) refreshPathParticles();
      else if (pausedScaleEdit || interpolationChanged) restartPreviewPreservingPlayback(previewTick.value);
      else if (collisionBlocksChanged) restartPreviewPreservingPlayback(next.playing ? 0 : previewTick.value);
      else if (motionChanged || !next.deathRespawn?.enabled) restartPreviewPreservingPlayback();
    }
  }
  scheduleHistorySnapshot();
  if (!suppressAutoSave) scheduleIndexedProjectSave();
  nextTick(() => refreshShellCustomSelects());
}, { deep: true });

/*
 * Theme is a per-machine preference shared with every other tool, not a property
 * of the emitter project. Reading it from project.settings.theme is what made the
 * emitter keep a different look from the builders and the shell.
 */
const appTheme = ref(readAppTheme());
watch(appTheme, (theme) => {
  document.documentElement.dataset.generatorTheme = theme;
  writeAppTheme(theme);
}, { immediate: true });
const adoptAppTheme = (next) => {
  if (next !== appTheme.value) appTheme.value = next;
};
const disposeAppThemeWatch = watchAppTheme(adoptAppTheme);
const disposeAppThemeApplied = onAppThemeChange(adoptAppTheme);
onBeforeUnmount(() => { disposeAppThemeWatch(); disposeAppThemeApplied(); });

onMounted(async () => {
  await consumeShellRouteState();
  if (disposed) return;
  await hydrateCurrentProjectTextures();
  if (disposed) return;
  previewRuntime.seek(project.value, 0);
  syncPreviewFrame();
  refreshShellCustomSelects();
  pushHistorySnapshot();
  startTickTimer();
  window.addEventListener('keydown', handleGeneratorHotkey, true);
  window.addEventListener('coo-shell-command', handleShellCommand);
  window.addEventListener('coo-project-close-request', handleProjectCloseRequest);
});

watch(() => [route.query.shellOpen, route.query.shellNew, route.query.projectId, route.query.workspaceProject], () => {
  void consumeShellRouteState();
});

watch(() => project.value.ticksPerSecond, () => {
  startTickTimer();
});

function startTickTimer() {
  window.clearInterval(tickTimer);
  const ticksPerSecond = Math.max(1, Number(project.value.ticksPerSecond || 20));
  const updateRate = Math.min(ticksPerSecond, MAX_PREVIEW_UPDATES_PER_SECOND);
  const tickStep = Math.max(1, Math.round(ticksPerSecond / updateRate));
  tickTimer = window.setInterval(() => {
    if (!project.value.playing || pathTransaction) return;
    previewRuntime.step(project.value, tickStep);
    syncPreviewFrame();
  }, Math.max(16, 1000 / updateRate));
}

onBeforeUnmount(() => {
  projectLoadToken += 1;
  displayLayer?.dispose();
  disposed = true;
  pathViewport?.dispose();
  collisionViewport?.dispose();
  motionViewport?.dispose();
  textureHydrationGeneration += 1;
  delete document.documentElement.dataset.generatorTheme;
  window.clearInterval(tickTimer);
  window.clearTimeout(historyTimer);
  window.clearTimeout(indexedSaveTimer);
  window.removeEventListener('keydown', handleGeneratorHotkey, true);
  window.removeEventListener('coo-shell-command', handleShellCommand);
  window.removeEventListener('coo-project-close-request', handleProjectCloseRequest);
  window.removeEventListener('pointermove', handlePanelResize);
  window.removeEventListener('pointerup', stopPanelResize);
  stopPanelResize();
});

function indexedProjectId() {
  return String(route.query.projectId || '');
}

async function saveIndexedProject() {
  const projectId = loadedProjectId.value;
  const filePath = currentProjectPath.value;
  if ((!projectId && !filePath) || !projectReady.value) return true;
  const fileSnapshot = serializeProject();
  const snapshot = JSON.parse(fileSnapshot);
  const operation = indexedSaveQueue.then(async () => {
    const shell = getElectronShell();
    if (filePath && !shell?.saveProjectFile) {
      throw new Error('当前环境无法自动保存这个项目文件。');
    }
    if (filePath) {
      const text = JSON.stringify(snapshot, null, 2);
      if (shell.autoSaveProjectFile) {
        const backup = await shell.autoSaveProjectFile({
          filePath,
          text,
          intervals: readAutoSaveIntervals(),
          currentBackupEnabled: readCurrentBackupEnabled()
        });
        if (!backup?.ok) {
          throw new Error(backup?.message || 'Generator 项目自动备份失败。');
        }
      }
      const result = await shell.saveProjectFile({
        title: '自动保存 Generator 项目',
        filePath,
        addToRecent: false,
        text
      });
      if (!result?.ok) {
        throw new Error(result?.message || '项目自动保存失败。');
      }
    }
    if (projectId) {
      await projectRepository.save({
        id: projectId,
        tool: 'generator',
        name: snapshot.name || snapshot.kotlin?.className || 'EmitterGenerator',
        description: snapshot.description || '',
        filePath,
        payload: snapshot
      });
    }
    savedFileSnapshot = fileSnapshot;
  });
  indexedSaveQueue = operation.catch(() => {});
  await operation;
  return true;
}

function scheduleIndexedProjectSave() {
  window.clearTimeout(indexedSaveTimer);
  if (!loadedProjectId.value && !currentProjectPath.value) return;
  indexedSaveTimer = window.setTimeout(() => {
    indexedSaveTimer = 0;
    saveIndexedProject().catch(showShellError);
  }, AUTO_SAVE_DELAY_MS);
}

onBeforeRouteLeave(async () => {
  projectLoadToken += 1;
  window.clearTimeout(indexedSaveTimer);
  try {
    await saveIndexedProject();
  } catch (error) {
    showShellError(error);
    return false;
  }
});

onBeforeRouteUpdate(async () => {
  projectLoadToken += 1;
  window.clearTimeout(indexedSaveTimer);
  try {
    await saveIndexedProject();
  } catch (error) {
    showShellError(error);
    return false;
  }
});

function restartPreview() {
  restartPreviewPreservingPlayback();
}

async function hydrateCurrentProjectTextures({ restartOnComplete = false } = {}) {
  textureHydrationGeneration += 1;
  const generation = textureHydrationGeneration;
  const targetProject = project.value;
  await hydrateCParticleTexturePreviews(targetProject.forceResources);
  if (generation !== textureHydrationGeneration || project.value !== targetProject) return false;
  if (restartOnComplete) restartPreview();
  return true;
}

function togglePreviewPlayback() {
  project.value.playing = !project.value.playing;
}

function seekPreview(tick) {
  if (tick === null || pathTransaction) return;
  project.value.playing = false;
  previewRuntime.seek(project.value, tick);
  syncPreviewFrame();
}

function syncPreviewFrame() {
  const tick = previewRuntime.getPreviewTick();
  if (previewTick.value === tick) syncPathViewport();
  else previewTick.value = tick;
  syncMotionViewport();
  syncPreviewPoints();
}

function restartPreviewAfterRootLifecycleChange() {
  const lifecycle = project.value.rootLifecycle;
  lifecycle.intervalTick = Math.max(1, Math.trunc(Number(lifecycle.intervalTick) || 1));
  lifecycle.maxTick = Math.max(1, Math.trunc(Number(lifecycle.maxTick) || 1));
  restartPreviewPreservingPlayback();
}

function restartPreviewAfterEmissionChange(card) {
  const emission = card?.emission;
  if (!emission) return;
  emission.startTick = Math.max(0, Math.trunc(Number(emission.startTick) || 0));
  const endTick = Math.trunc(Number(emission.endTick));
  emission.endTick = Number.isFinite(endTick) && endTick >= 0
    ? Math.max(emission.startTick, endTick)
    : -1;
  emission.burstInterval = Math.max(1, Math.trunc(Number(emission.burstInterval) || 1));
  restartPreviewPreservingPlayback();
}

function clearPreviewParticles() {
  previewRuntime.clearParticles();
  syncPreviewPoints();
}

function syncPreviewPoints() {
  const data = previewRuntime.snapshotRenderData(project.value, { emitterId: activeSoloEmitter.value?.id });
  const errors = [...(data.errors || [])];
  const displays = Array.isArray(data) ? data.filter(point => point.displayEmission) : [];
  if (displayLayer) {
    try {
      displayLayer.sync(displays.flatMap(point => evaluateEmittedDisplay(point, displayCamera.position)), previewRuntime.getPreviewTick());
    } catch (error) {
      displayLayer.sync([]);
      errors.push({ message: error.message });
    }
    if (displayError) errors.push({ message: displayError });
  }
  previewErrors.value = errors;
  previewWarnings.value = Array.isArray(data?.warnings) ? data.warnings : [];
  previewPoints.value = applyPreviewRenderScale(
    displays.length ? data.filter(point => !point.displayEmission) : data,
    project.value.settings.particleRenderScale
  );
}

function applyPreviewRenderScale(data, scale) {
  const factor = clampNumber(scale, 0.05, 20, 1);
  if (Math.abs(factor - 1) < 0.0001) return data;
  if (data?.kind === 'preview-buffers') {
    const sizes = new Float32Array(data.sizes);
    const scaleXs = data.scaleXs ? new Float32Array(data.scaleXs) : null;
    const scaleYs = data.scaleYs ? new Float32Array(data.scaleYs) : null;
    const count = Math.max(0, Math.trunc(Number(data.count || 0)));
    for (let index = 0; index < count; index += 1) {
      sizes[index] *= factor;
      if (scaleXs) scaleXs[index] *= factor;
      if (scaleYs) scaleYs[index] *= factor;
    }
    return { ...data, sizes, ...(scaleXs ? { scaleXs } : {}), ...(scaleYs ? { scaleYs } : {}) };
  }
  if (!Array.isArray(data)) return data;
  const scaled = data.map((point) => ({
    ...point,
    scaleX: multiplyPositive(point.scaleX, factor),
    scaleY: multiplyPositive(point.scaleY, factor),
    size: multiplyPositive(point.size, factor)
  }));
  if (Object.prototype.hasOwnProperty.call(data, 'effectSignature')) {
    Object.defineProperty(scaled, 'effectSignature', {
      value: data.effectSignature,
      configurable: true,
      writable: true,
      enumerable: false
    });
  }
  return scaled;
}

function multiplyPositive(value, factor) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric * factor : value;
}

function addEmitter() {
  const card = createEmitterCard({ name: `发射器 #${project.value.emitters.length + 1}` });
  project.value.emitters.push(card);
  project.value.selectedEmitterId = card.id;
  project.value.leftTab = 'emitters';
}

function cloneEmitter(card) {
  const clone = createEmitterCard(JSON.parse(JSON.stringify({
    ...card,
    id: undefined,
    name: `${card.name} 副本`
  })));
  project.value.emitters.push(clone);
  project.value.selectedEmitterId = clone.id;
}

function removeEmitter(id) {
  if (project.value.emitters.length <= 1) return;
  const index = project.value.emitters.findIndex((card) => card.id === id);
  if (index < 0) return;
  project.value.emitters.splice(index, 1);
  project.value.selectedEmitterId = project.value.emitters[Math.max(0, index - 1)]?.id || project.value.emitters[0]?.id || '';
}

function moveEmitter(index, delta) {
  const next = index + delta;
  if (next < 0 || next >= project.value.emitters.length) return;
  const [item] = project.value.emitters.splice(index, 1);
  project.value.emitters.splice(next, 0, item);
}

function addQueue() {
  const queue = createCommandQueue({ name: `CPU 粒子处理力 ${project.value.commandQueues.length + 1}` });
  project.value.commandQueues.push(queue);
  project.value.selectedQueueId = queue.id;
}

function removeQueue(id) {
  if (project.value.commandQueues.length <= 1) return;
  const index = project.value.commandQueues.findIndex((queue) => queue.id === id);
  if (index < 0) return;
  project.value.commandQueues.splice(index, 1);
  project.value.selectedQueueId = project.value.commandQueues[Math.max(0, index - 1)]?.id || project.value.commandQueues[0]?.id || '';
}

function addQueueCommandToSelected() {
  if (!selectedQueue.value) return;
  selectedQueue.value.commands.push(createQueueCommand({ label: `命令 ${selectedQueue.value.commands.length + 1}` }));
}

function addForceCommandFromSidebar() {
  if (enabledCParticleForceCount.value >= cparticleForceLimit) return;
  project.value.forceCommands.push(createCParticleForceCommand({
    label: `Force Command ${project.value.forceCommands.length + 1}`
  }));
  selectedForceCommandId.value = project.value.forceCommands.at(-1).id;
}

function addForceResourceFromSidebar() {
  project.value.forceResources.push(createCParticleForceResource({
    name: `resource_${project.value.forceResources.length + 1}`
  }));
}

function makeCParticleNamedValueId(prefix) {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid
    ? `${prefix}_${uuid}`
    : `${prefix}_${Date.now().toString(16)}_${Math.random().toString(16).slice(2)}`;
}

function addCParticleSignFromSidebar() {
  project.value.signs.push({
    id: makeCParticleNamedValueId('sign'),
    name: nextAvailableCParticleDefinitionName(project.value.signs, 'sign', 'SIGN'),
    value: nextAvailableCParticleSignValue(project.value.signs)
  });
}

function addCParticleCommandMaskFromSidebar() {
  const value = nextCParticleCommandMaskValue.value;
  if (value === null) return;
  project.value.commandMasks.push({
    id: makeCParticleNamedValueId('mask'),
    name: nextAvailableCParticleDefinitionName(project.value.commandMasks, 'command', 'COMMAND_MASK'),
    value
  });
}

function toggleGpuCommandMask(card, maskId, checked) {
  const refs = card.gpu.commandMaskRefs;
  const index = refs.indexOf(maskId);
  if (checked && index < 0) refs.push(maskId);
  if (!checked && index >= 0) refs.splice(index, 1);
}

function removeQueueCommand(queue, commandId) {
  const index = queue.commands.findIndex((command) => command.id === commandId);
  if (index >= 0) queue.commands.splice(index, 1);
}

function updateQueueSigns(text) {
  if (!selectedQueue.value) return;
  selectedQueue.value.signs = String(text || '')
    .split(',')
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isFinite(item))
    .map((item) => Math.trunc(item));
}

function updateCollisionTargets(card, text) {
  if (!card?.physics) return;
  card.physics.collisionTargets = normalizeCollisionTargets(text);
}

function syncBillboardScaleMode(card) {
  if (!card?.render) return;
  if (card.render.billboardMode !== 'none') {
    card.curves.rotation.syncAxes = false;
  }
}

function scaleModeOptions() {
  return [
    { id: 'uniform_xy', label: 'XY 等比' },
    { id: 'xyz', label: '宽高独立' }
  ];
}

function showRotationAxisCurves(card) {
  return card?.render?.billboardMode === 'none' && card.curves.rotation.syncAxes === false;
}

function axisYaw(card) {
  const axis = normalizeVector(card?.render?.axis || { x: 0, y: 1, z: 0 });
  return formatAngle(Math.atan2(axis.x, axis.z) * 180 / Math.PI);
}

function axisPitch(card) {
  const axis = normalizeVector(card?.render?.axis || { x: 0, y: 1, z: 0 });
  return formatAngle(Math.asin(clampNumber(axis.y, -1, 1, 1)) * 180 / Math.PI);
}

function updateAxisAngle(card, key, value) {
  if (!card?.render) return;
  const yaw = key === 'yaw' ? Number(value) : Number(axisYaw(card));
  const pitch = key === 'pitch' ? Number(value) : Number(axisPitch(card));
  const yawRad = (Number.isFinite(yaw) ? yaw : 0) * Math.PI / 180;
  const pitchRad = (Number.isFinite(pitch) ? pitch : 90) * Math.PI / 180;
  const horizontal = Math.cos(pitchRad);
  card.render.axis = {
    x: Number((Math.sin(yawRad) * horizontal).toFixed(6)),
    y: Number(Math.sin(pitchRad).toFixed(6)),
    z: Number((Math.cos(yawRad) * horizontal).toFixed(6))
  };
}

function formatAngle(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Number(numeric.toFixed(3)).toString() : '0';
}

function emitterTypeLabel(type) {
  return emitterTypes.find((item) => item.id === type)?.label || type;
}

function duplicateEmitterSignCount(card) {
  return countDuplicateEmitterSigns(project.value.emitters, card, bindingResolver.value);
}

function formatFps(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? String(Math.max(0, Math.round(numeric))) : '--';
}

function recordHotkey(key, event) {
  if (!event || event.key === 'Tab' || event.key === 'Escape') return;
  const hotkey = event.key === 'Backspace' ? '' : eventToHotkey(event);
  if (!hotkey && event.key !== 'Backspace') return;
  const hotkeys = project.value.settings.hotkeys || (project.value.settings.hotkeys = {});
  Object.keys(GENERATOR_HOTKEY_DEFAULTS).forEach((otherKey) => {
    if (otherKey !== key && hotkeys[otherKey] === hotkey) hotkeys[otherKey] = '';
  });
  hotkeys[key] = hotkey;
}

function formatHotkey(code) {
  return hotkeyToHuman(code);
}

function commandParamFields(command) {
  return COMMAND_TYPE_OPTIONS.find((item) => item.id === command.type)?.params || [];
}

function syncCommandType(command) {
  const option = COMMAND_TYPE_OPTIONS.find((item) => item.id === command.type);
  command.params = createDefaultCommandParams(command.type);
  if (option) command.label = option.label;
}

function startPanelResize(side, event) {
  if (event.button !== 0) return;
  const rect = event.currentTarget.parentElement.getBoundingClientRect();
  panelResize = {
    side, x: event.clientX, width: dockWidth.value, objectWidth: objectWidth.value,
    maxWidth: Math.max(320, rect.width - objectWidth.value - 340), maxObjectWidth: Math.max(200, rect.width - dockWidth.value - 340),
    target: event.currentTarget, pointerId: event.pointerId
  };
  event.preventDefault();
  event.currentTarget.setPointerCapture(event.pointerId);
  window.addEventListener('pointermove', handlePanelResize);
  window.addEventListener('pointerup', stopPanelResize);
  window.addEventListener('pointercancel', cancelPanelResize);
  window.addEventListener('blur', cancelPanelResize);
  window.addEventListener('keydown', handlePanelResizeKey, true);
}

function handlePanelResize(event) {
  if (!panelResize || event.pointerId !== panelResize.pointerId) return;
  if (panelResize.side === 'width') dockWidth.value = clampNumber(panelResize.width + panelResize.x - event.clientX, 320, panelResize.maxWidth, 440);
  else objectWidth.value = clampNumber(panelResize.objectWidth + event.clientX - panelResize.x, 200, panelResize.maxObjectWidth, 260);
}

function resizePanelWithKey(side, event) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const rect = event.currentTarget.parentElement.getBoundingClientRect();
  if (side === 'width') dockWidth.value = clampNumber(dockWidth.value + (event.key === 'ArrowLeft' ? 16 : -16), 320, Math.max(320, rect.width - objectWidth.value - 340), 400);
  else objectWidth.value = clampNumber(objectWidth.value + (event.key === 'ArrowRight' ? 16 : -16), 200, Math.max(200, rect.width - dockWidth.value - 340), 260);
  persistDockLayout();
}
function persistDockLayout() {
  try { localStorage.setItem('coo-emitter-dock-layout', JSON.stringify({ width: dockWidth.value, objectWidth: objectWidth.value })); } catch { /* 布局存储不可用时仍可编辑。 */ }
}
function handlePanelResizeKey(event) {
  if (event.key !== 'Escape') return;
  event.preventDefault(); event.stopImmediatePropagation(); cancelPanelResize();
}
function cancelPanelResize() {
  if (panelResize) { dockWidth.value = panelResize.width; objectWidth.value = panelResize.objectWidth; }
  stopPanelResize();
}

function stopPanelResize() {
  const previous = panelResize;
  panelResize = null;
  if (previous?.target.hasPointerCapture(previous.pointerId)) previous.target.releasePointerCapture(previous.pointerId);
  window.removeEventListener('pointermove', handlePanelResize);
  window.removeEventListener('pointerup', stopPanelResize);
  window.removeEventListener('pointercancel', cancelPanelResize);
  window.removeEventListener('blur', cancelPanelResize);
  window.removeEventListener('keydown', handlePanelResizeKey, true);
  if (previous) persistDockLayout();
}

function resetPreviewAfterProjectChange() {
  soloEmitterId.value = '';
  restartPreviewPreservingPlayback();
  pushHistorySnapshot();
}

function loadProjectText(text, filePath = '') {
  const nextProject = normalizeGeneratorProject(JSON.parse(text));
  suppressNextProjectAutoSave = true;
  project.value = nextProject;
  currentProjectPath.value = filePath || '';
  savedFileSnapshot = JSON.stringify(project.value);
  resetPreviewAfterProjectChange();
  void hydrateCurrentProjectTextures({ restartOnComplete: true });
}

function defaultProjectFileBase() {
  return sanitizeFileBase(project.value.name || project.value.kotlin?.className || 'EmitterGenerator', 'EmitterGenerator');
}

function showShellError(resultOrError) {
  if (!resultOrError || resultOrError.ok || resultOrError.canceled) {
    return;
  }
  const message = resultOrError.message || String(resultOrError);
  if (message) {
    window.alert(message);
  }
}

function clearShellQuery() {
  const query = { ...route.query };
  const hadShellQuery = Object.prototype.hasOwnProperty.call(query, 'shellOpen')
    || Object.prototype.hasOwnProperty.call(query, 'shellNew');
  if (!hadShellQuery) {
    return;
  }
  delete query.shellOpen;
  delete query.shellNew;
  router.replace({ name: 'generator', query }).catch(() => {});
}

async function loadIndexedProject(projectId) {
  const token = ++projectLoadToken;
  projectReady.value = false;
  try {
    const record = await projectRepository.get('generator', projectId);
    if (token !== projectLoadToken) return false;
    if (!record?.payload) {
      throw new Error('找不到该 Generator 项目，请返回项目页重新打开。');
    }
    let filePath = String(record.filePath || '');
    const shell = getElectronShell();
    let projectData = classifyProjectData(record);
    if (filePath && shell?.readTextFile) {
      const result = await shell.readTextFile(filePath, { addToRecent: false });
      if (token !== projectLoadToken) return false;
      if (!result?.ok) throw new Error(result?.message || '无法读取 Generator 项目文件。');
      projectData = parseProjectText(result.text, filePath);
      filePath = String(result.writableFilePath || filePath);
    }
    const { type, payload } = projectData;
    if (type !== 'generator') {
      throw new Error(`项目类型不匹配：当前页面需要 generator，项目内容为 ${type}。`);
    }
    loadProjectText(JSON.stringify(payload), shell?.saveProjectFile ? filePath : '');
    loadedProjectId.value = projectId;
    return true;
  } finally {
    if (token === projectLoadToken) projectReady.value = true;
  }
}

async function consumeShellRouteState() {
  const pending = consumePendingGeneratorProject(String(route.query.shellOpen || ''));
  if (pending?.text) {
    projectLoadToken += 1;
    try {
      loadProjectText(pending.text, pending.filePath || '');
      loadedProjectId.value = String(pending.projectId || '');
      projectReady.value = true;
    } catch (error) {
      showShellError(error);
    }
    clearShellQuery();
    return;
  }

  const managed = workspaceProjectFromRoute(route);
  if (managed?.type === 'generator' && managed.filePath !== currentProjectPath.value) {
    const token = ++projectLoadToken;
    projectReady.value = false;
    try {
      const result = await getElectronShell().readTextFile(managed.filePath, { addToRecent: false });
      if (token !== projectLoadToken) return;
      if (!result?.ok) throw new Error(result?.message || '无法打开工作区项目。');
      const data = parseProjectText(result.text, managed.filePath);
      if (data.type !== 'generator') throw new Error('项目类型与当前编辑器不匹配。');
      loadProjectText(JSON.stringify(data.payload), managed.filePath);
      loadedProjectId.value = '';
    } catch (error) {
      if (token !== projectLoadToken) return;
      showShellError(error);
      await router.replace({ name: 'project-workspace' });
    } finally {
      if (token === projectLoadToken) projectReady.value = true;
    }
    return;
  }

  if (route.query.shellNew) {
    resetProject();
    projectReady.value = true;
    clearShellQuery();
  } else if (route.query.shellOpen) {
    clearShellQuery();
  }

  const projectId = indexedProjectId();
  if (projectId) {
    if (loadedProjectId.value === projectId && projectReady.value) return;
    try {
      await loadIndexedProject(projectId);
    } catch (error) {
      showShellError(error);
      await router.replace({ name: 'workbench', query: { projectError: error?.message || String(error) } });
    }
    return;
  }
  projectLoadToken += 1;
  loadedProjectId.value = '';
  projectReady.value = true;
}

async function openProjectWithShell() {
  const shell = getElectronShell();
  if (!shell?.openProjectFile) {
    return;
  }
  const result = await shell.openProjectFile();
  if (result?.ok) {
    try {
      await openProjectResult(router, result);
    } catch (error) {
      showShellError(error);
    }
    return;
  }
  showShellError(result);
}

async function openRecentProjectWithShell(filePath) {
  const shell = getElectronShell();
  if (!shell?.readTextFile) {
    return;
  }
  const result = await shell.readTextFile(filePath);
  if (result?.ok) {
    try {
      await openProjectResult(router, result);
    } catch (error) {
      showShellError(error);
    }
    return;
  }
  showShellError(result);
}

async function saveProjectWithShell(forceDialog = false) {
  if (!forceDialog && (loadedProjectId.value || currentProjectPath.value)) {
    try {
      await saveIndexedProject();
      return { ok: true };
    } catch (error) {
      showShellError(error);
      return { ok: false, message: error?.message || String(error) };
    }
  }
  const shell = getElectronShell();
  if (!shell?.saveProjectFile) {
    downloadJsonInBrowser();
    return { ok: true };
  }
  const fileSnapshot = serializeProject();
  const result = await shell.saveProjectFile({
    title: 'Save Generator Project',
    filePath: forceDialog ? '' : currentProjectPath.value,
    forceDialog,
    defaultPath: `${defaultProjectFileBase()}.json`,
    text: JSON.stringify(JSON.parse(fileSnapshot), null, 2)
  });
  if (result?.ok) {
    if (forceDialog && workspaceProjectFromRoute(route)) return result;
    currentProjectPath.value = result.filePath || currentProjectPath.value;
    savedFileSnapshot = fileSnapshot;
    if (loadedProjectId.value) await saveIndexedProject();
    return result;
  }
  showShellError(result);
  return result || { ok: false, message: '项目保存失败。' };
}

async function inspectProjectBeforeClose() {
  if (loadedProjectId.value || currentProjectPath.value) {
    window.clearTimeout(indexedSaveTimer);
    try {
      await saveIndexedProject();
      return { handled: true, dirty: false, autoSaved: true };
    } catch (error) {
      return {
        handled: true,
        dirty: true,
        autoSaved: false,
        projectName: project.value.name || 'Generator 项目',
        message: error?.message || String(error)
      };
    }
  }
  return {
    handled: true,
    dirty: serializeProject() !== savedFileSnapshot,
    autoSaved: false,
    projectName: project.value.name || 'Generator 项目',
    filePath: currentProjectPath.value
  };
}

async function saveProjectBeforeClose() {
  return saveProjectWithShell(false);
}

function handleProjectCloseRequest(event) {
  const request = event?.detail;
  if (!request?.respondWith) return;
  if (request.action === 'inspect') {
    request.respondWith(inspectProjectBeforeClose());
  } else if (request.action === 'save') {
    request.respondWith(saveProjectBeforeClose());
  }
}

async function exportKotlinWithShell() {
  const shell = getElectronShell();
  try {
    const exported = await tryExportWorkspaceKotlin(currentProjectPath.value, target =>
      workspaceEmitterKotlin(project.value, target, shell, displayRoot.value));
    if (exported) return;
    const text = generateEmitterKotlin(project.value);
    const filename = `${sanitizeFileBase(project.value.kotlin?.className || project.value.name || 'EmitterGenerator', 'EmitterGenerator')}.kt`;
    if (!shell?.saveTextFile) {
      downloadTextFile(filename, text);
      return;
    }
    const result = await shell.saveTextFile({
      title: 'Export Kotlin',
      defaultPath: filename,
      filters: [
        { name: 'Kotlin Source', extensions: ['kt'] },
        { name: 'All Files', extensions: ['*'] }
      ],
      addToRecent: false,
      text
    });
    showShellError(result);
  } catch (error) {
    showShellError(error);
  }
}

async function handleShellCommand(event) {
  const command = event?.detail || {};
  if (command.type === 'new-project') {
    event.preventDefault();
    await router.push({ name: 'workbench', query: { create: String(Date.now()) } });
    return;
  }
  if (command.type === 'open-project') {
    event.preventDefault();
    await openProjectWithShell();
    return;
  }
  if (command.type === 'open-recent-project') {
    event.preventDefault();
    await openRecentProjectWithShell(command.filePath);
    return;
  }
  if (command.type === 'save-project') {
    event.preventDefault();
    await saveProjectWithShell(false);
    return;
  }
  if (command.type === 'save-as-project') {
    event.preventDefault();
    await saveProjectWithShell(true);
    return;
  }
  if (command.type === 'export-kotlin') {
    event.preventDefault();
    exportKotlinWithShell();
  }
}

function downloadJsonInBrowser() {
  const blob = new Blob([JSON.stringify(project.value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${project.value.name || 'EmitterGenerator'}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

const layoutControls = ref(null);
function requestProjectReset() {
  if (!window.confirm('重置当前发射器项目？现有发射器和项目设置将被默认配置替换。')) return;
  resetProject();
  closeGeneratorSettings();
}

function resetProject() {
  textureHydrationGeneration += 1;
  project.value = createGeneratorProject();
  loadedProjectId.value = indexedProjectId();
  savedFileSnapshot = serializeProject();
  resetPreviewAfterProjectChange();
}

async function copyKotlin() {
  try {
    const path = currentProjectPath.value;
    const shell = getElectronShell();
    let text;
    if (displayRoot.value && path) {
      const lookup = await shell.getWorkspaceExportTarget(path);
      if (!lookup?.ok || !lookup.target) throw new Error(lookup?.message || '找不到 Kotlin 导出位置。');
      text = await workspaceEmitterKotlin(project.value, lookup.target, shell, displayRoot.value);
    } else text = generateEmitterKotlin(project.value);
    await navigator.clipboard?.writeText(text);
  } catch (error) {
    showShellError(error);
  }
}

function serializeProject() {
  return JSON.stringify(project.value);
}

function beginNumericScrubHistory(cancel) {
  window.clearTimeout(historyTimer);
  pushHistorySnapshot();
  activeNumericScrubs.add(cancel);
  return () => {
    activeNumericScrubs.delete(cancel);
    pushHistorySnapshot();
  };
}

function pushHistorySnapshot() {
  if (historyApplying || activeNumericScrubs.size || disposed) return;
  const document = { ...project.value };
  for (const key of ['playing', 'selectedEmitterId', 'selectedQueueId', 'pageMode', 'leftTab', 'settings']) delete document[key];
  const snapshot = JSON.stringify(document);
  if (undoStack[undoStack.length - 1] === snapshot) return;
  undoStack.push(snapshot);
  if (undoStack.length > 80) undoStack.shift();
  redoStack.length = 0;
}

function setTickActions(actions) {
  // 连续拼接的两次放置可能短于通用输入防抖时间，每次提交前保留独立撤销点。
  pushHistorySnapshot();
  project.value.doTick.actions = actions;
}

function scheduleHistorySnapshot() {
  if (historyApplying || pathTransaction || activeNumericScrubs.size) return;
  window.clearTimeout(historyTimer);
  historyTimer = window.setTimeout(pushHistorySnapshot, 250);
}

function restoreProjectSnapshot(snapshot) {
  historyApplying = true;
  const session = Object.fromEntries(['playing', 'selectedEmitterId', 'selectedQueueId', 'pageMode', 'leftTab', 'settings'].map((key) => [key, project.value[key]]));
  project.value = normalizeGeneratorProject({ ...JSON.parse(snapshot), ...session });
  void hydrateCurrentProjectTextures();
  window.setTimeout(() => {
    historyApplying = false;
  }, 0);
}

function undoProject() {
  if (activeNumericScrubs.size) { activeNumericScrubs.forEach(cancel => cancel()); return; }
  if (pathTransaction) { pathViewport?.cancel(); cancelPathDraft(); return; }
  pushHistorySnapshot();
  if (undoStack.length <= 1) return;
  const current = undoStack.pop();
  redoStack.push(current);
  restoreProjectSnapshot(undoStack[undoStack.length - 1]);
}

function redoProject() {
  if (activeNumericScrubs.size) { activeNumericScrubs.forEach(cancel => cancel()); return; }
  if (pathTransaction) { pathViewport?.cancel(); cancelPathDraft(); return; }
  if (!redoStack.length) return;
  const snapshot = redoStack.pop();
  undoStack.push(snapshot);
  restoreProjectSnapshot(snapshot);
}

function removeSelectedEmitter() {
  if (!selectedEmitter.value || project.value.emitters.length <= 1) return;
  removeEmitter(selectedEmitter.value.id);
}

function selectGeneratorTab(tabId) {
  project.value.pageMode = 'editor';
  if (tabId === 'paths') {
    switchPathWorkspace(emitterMotionWorkspace.value);
  } else if (pathWorkspace.value || project.value.leftTab !== tabId) {
    closePathWorkspace();
    project.value.leftTab = tabId;
  }
  layoutControls.value?.inspect();
}

function toggleGeneratorSettings() {
  settingsOpen.value = !settingsOpen.value;
  if (settingsOpen.value) setSettingsMessage('');
}

function closeGeneratorSettings() {
  settingsOpen.value = false;
  setSettingsMessage('');
}

function openGeneratorHotkeys() {
  hotkeyCaptureKey.value = '';
  hotkeysOpen.value = true;
}

function closeGeneratorHotkeys() {
  hotkeyCaptureKey.value = '';
  hotkeysOpen.value = false;
}

function startHotkeyCapture(key) {
  hotkeyCaptureKey.value = String(key || '');
}

function clearHotkey(key) {
  const hotkeys = project.value.settings.hotkeys || (project.value.settings.hotkeys = {});
  hotkeys[key] = '';
  hotkeyCaptureKey.value = '';
}

function setSettingsMessage(text, isError = false) {
  settingsMessage.value = String(text || '');
  settingsMessageIsError.value = Boolean(isError);
}

function exportGeneratorSettings() {
  try {
    const payload = {
      settings: JSON.parse(JSON.stringify(project.value.settings || {})),
      kotlin: JSON.parse(JSON.stringify(project.value.kotlin || {})),
      ticksPerSecond: project.value.ticksPerSecond,
      previewTicks: project.value.previewTicks,
      ts: Date.now()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'emitter_generator.settings.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setSettingsMessage('设置已导出');
  } catch (error) {
    setSettingsMessage(`设置导出失败：${error?.message || error}`, true);
  }
}

async function importGeneratorSettings(file) {
  try {
    const parsed = JSON.parse(await file.text()) || {};
    const incoming = parsed.settings && typeof parsed.settings === 'object'
      ? parsed.settings
      : (parsed.hotkeys || parsed.kotlin ? {} : parsed);
    project.value.settings = { ...project.value.settings, ...incoming };
    if (parsed.hotkeys && typeof parsed.hotkeys === 'object') {
      project.value.settings.hotkeys = { ...project.value.settings.hotkeys, ...parsed.hotkeys };
    }
    if (parsed.kotlin && typeof parsed.kotlin === 'object') {
      project.value.kotlin = { ...project.value.kotlin, ...parsed.kotlin };
    }
    if (Number.isFinite(Number(parsed.ticksPerSecond))) project.value.ticksPerSecond = Number(parsed.ticksPerSecond);
    if (Number.isFinite(Number(parsed.previewTicks))) project.value.previewTicks = Number(parsed.previewTicks);
    project.value = normalizeGeneratorProject(project.value);
    void hydrateCurrentProjectTextures({ restartOnComplete: true });
    setSettingsMessage('设置已导入');
  } catch (error) {
    setSettingsMessage(`设置导入失败：${error?.message || error}`, true);
  }
}

function resetAllHotkeys() {
  project.value.settings.hotkeys = { ...GENERATOR_HOTKEY_DEFAULTS };
  hotkeyCaptureKey.value = '';
}

function handleGeneratorHotkey(event) {
  if (activeNumericScrubs.size && event.key === 'Escape') return;
  if (event.target instanceof Element && event.target.closest('[data-project-workspace-controls]')) return;
  if (particlePreview.value) return;
  if (pathTransaction && event.key === 'Escape') {
    event.preventDefault();
    pathViewport?.cancel();
    cancelPathDraft();
    return;
  }
  // While the hotkeys modal is capturing, every key belongs to the binding
  // being recorded — swallow it before any shortcut can fire.
  if (hotkeyCaptureKey.value) {
    if (event.key === 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      hotkeyCaptureKey.value = '';
      return;
    }
    if (event.key === 'Backspace') {
      clearHotkey(hotkeyCaptureKey.value);
      return;
    }
    recordHotkey(hotkeyCaptureKey.value, event);
    hotkeyCaptureKey.value = '';
    return;
  }
  if (event.key === 'Escape' && hotkeysOpen.value) {
    event.preventDefault();
    closeGeneratorHotkeys();
    return;
  }
  if (hotkeysOpen.value) return;
  if (event.repeat && matchesHotkey(event, 'toggleSettings')) return;
  if (event.key === 'Escape' && settingsOpen.value) {
    event.preventDefault();
    closeGeneratorSettings();
    return;
  }
  if (isEditableHotkeyTarget(event.target)) return;
  if (matchesHotkey(event, 'toggleSettings')) {
    event.preventDefault();
    toggleGeneratorSettings();
    return;
  }
  if (settingsOpen.value) return;
  if (collisionViewport?.handleKey(event)) return;
  if (matchesHotkey(event, 'undo')) {
    event.preventDefault();
    undoProject();
    return;
  }
  if (matchesHotkey(event, 'redo') || matchesRedoAlias(event)) {
    event.preventDefault();
    redoProject();
    return;
  }
  if (matchesHotkey(event, 'playPause')) {
    event.preventDefault();
    togglePreviewPlayback();
    return;
  }
  if (matchesHotkey(event, 'clearParticles')) {
    event.preventDefault();
    clearPreviewParticles();
    return;
  }
  if (matchesHotkey(event, 'deleteEmitter')) {
    event.preventDefault();
    removeSelectedEmitter();
    return;
  }
  if (matchesHotkey(event, 'resetCamera')) {
    event.preventDefault();
    previewCanvasRef.value?.resetCamera();
    return;
  }
  if (matchesHotkey(event, 'fullscreen')) {
    event.preventDefault();
    previewCanvasRef.value?.toggleFullscreen();
  }
}

function matchesHotkey(event, key) {
  return hotkeyMatchEvent(event, configuredHotkey(key));
}

function configuredHotkey(key) {
  const hotkeys = project.value.settings.hotkeys || {};
  return Object.prototype.hasOwnProperty.call(hotkeys, key)
    ? hotkeys[key]
    : GENERATOR_HOTKEY_DEFAULTS[key];
}

function matchesRedoAlias(event) {
  const redoHotkey = configuredHotkey('redo');
  if (redoHotkey === 'Mod+Shift+KeyZ') return hotkeyMatchEvent(event, 'Mod+KeyY');
  if (redoHotkey === 'Mod+KeyY') return hotkeyMatchEvent(event, 'Mod+Shift+KeyZ');
  return false;
}

function isEditableHotkeyTarget(target) {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function resolvePreviewCycle(rawProject) {
  const normalized = normalizeGeneratorProject(rawProject);
  const maxParticleLife = Math.max(1, ...normalized.emitters.map((card) => Number(card.particle.lifeMax || 1)));
  const configured = Number(normalized.previewTicks || 0);
  const rootMax = normalized.rootLifecycle.mode === 'interval_n_tick' ? Number(normalized.rootLifecycle.maxTick || 0) : 0;
  return Math.max(60, configured, rootMax, maxParticleLife + 40);
}

function buildPreviewPoints(rawProject, tick) {
  const normalized = rawProject;
  const points = [];
  const emitters = Array.isArray(normalized.emitters) ? normalized.emitters : [];
  const maxLife = Math.max(1, ...emitters.map((card) => Number(card.particle?.lifeMax || 1)));
  const fromTick = Math.max(0, tick - maxLife);
  const maxPreviewPoints = 2600;
  emitters.forEach((card, cardIndex) => {
    if (!card.enabled) return;
    for (let spawnTick = fromTick; spawnTick <= tick; spawnTick += 1) {
      if (points.length >= maxPreviewPoints) return;
      if (!isEmitterActive(card, spawnTick)) continue;
      const countRand = seededRandom(cardIndex * 173 + spawnTick * 101);
      const countMin = Math.max(1, Number(card.particle.countMin || 1));
      const countMax = Math.max(countMin, Number(card.particle.countMax || countMin));
      const count = Math.min(128, Math.max(1, Math.round(countMin + (countMax - countMin) * countRand())));
      for (let i = 0; i < count; i += 1) {
        if (points.length >= maxPreviewPoints) return;
        const rand = seededRandom(cardIndex * 100000 + i * 9176 + spawnTick * 37);
        const life = sampleParticleLife(card, rand);
        const age = tick - spawnTick;
        if (age < 0 || age >= life) continue;
        const agePercent = clampNumber((age / Math.max(1, life)) * 100, 0, 100, 0);
        points.push(buildPreviewParticle(card, cardIndex, i, age, agePercent, life, rand));
      }
    }
  });
  return points;
}

function buildPreviewParticle(card, cardIndex, particleIndex, age, agePercent, life, rand) {
  const lifeAlpha = clamp01(agePercent / 100);
  const sizeX = Math.max(0, samplePreviewCurve(card.curves.size.x, agePercent));
  const sizeY = card.render.scaleMode === 'xyz' && !card.curves.size.syncAxes
    ? Math.max(0, samplePreviewCurve(card.curves.size.y, agePercent))
    : sizeX;
  const baseScale = card.render.scaleMode === 'xyz'
    ? {
      x: Math.max(0, Number(card.render.baseScale.x || 0)),
      y: Math.max(0, Number(card.render.baseScale.y || card.render.baseScale.x || 0))
    }
    : {
      x: Math.max(0, Number(card.render.baseScale.x || 0)),
      y: Math.max(0, Number(card.render.baseScale.x || 0))
    };
  const alpha = clamp01((Number(card.render.alpha ?? 100) / 100) * (samplePreviewCurve(card.curves.opacity, agePercent) / 100));
  const light = card.curves.light?.enabled
    ? clampNumber(samplePreviewCurve(card.curves.light, agePercent), -1, 15, Number(card.render.light ?? 15))
    : Number(card.render.light ?? 15);
  const colorProgress = card.curves.color?.enabled
    ? clamp01(samplePreviewCurve(card.curves.color, agePercent))
    : 0;
  const color = interpolateHex(card.particle.colorStart, card.particle.colorEnd, colorProgress, light);
  const rotation = samplePreviewRotation(card, agePercent);
  const base = sampleEmitterPoint(card, rand);
  const velocity = sampleVelocity(card, rand);
  const scale = {
    x: baseScale.x * sizeX,
    y: baseScale.y * sizeY
  };
  return {
    x: base.x + velocity.x * age * 0.18,
    y: base.y + velocity.y * age * 0.18,
    z: base.z + velocity.z * age * 0.18,
    color,
    alpha,
    light,
    effectClass: card.render.effectClass,
    textureSheet: card.render.textureSheet,
    billboardMode: card.render.billboardMode,
    axis: { ...card.render.axis },
    roll: rotation.roll,
    yaw: rotation.yaw,
    pitch: rotation.pitch,
    scaleX: scale.x,
    scaleY: scale.y,
    size: Math.max(0.01, (scale.x + scale.y) / 2),
    age,
    life,
    seed: cardIndex * 100000 + particleIndex
  };
}

function sampleParticleLife(card, rand) {
  const min = Math.max(1, Number(card.particle.lifeMin || 1));
  const max = Math.max(min, Number(card.particle.lifeMax || min));
  return Math.max(1, Math.round(min + (max - min) * rand()));
}

function isEmitterActive(card, tick) {
  const start = Number(card.emission.startTick || 0);
  const end = Number(card.emission.endTick ?? -1);
  if (tick < start) return false;
  if (end >= 0 && tick > end) return false;
  if (card.emission.mode === 'once') return tick === start;
  if (card.emission.mode === 'burst') return ((tick - start) % Math.max(1, Number(card.emission.burstInterval || 1))) === 0;
  return true;
}

function samplePreviewRotation(card, agePercent) {
  const rollCurve = samplePreviewCurve(card.curves.rotation.roll, agePercent);
  const yawCurve = card.curves.rotation.syncAxes
    ? rollCurve
    : samplePreviewCurve(card.curves.rotation.yaw, agePercent);
  const pitchCurve = card.curves.rotation.syncAxes
    ? rollCurve
    : samplePreviewCurve(card.curves.rotation.pitch, agePercent);
  return {
    roll: Number(card.render.roll || 0) + rollCurve,
    yaw: card.render.billboardMode === 'none' ? Number(card.render.yaw || 0) + yawCurve : 0,
    pitch: card.render.billboardMode === 'none' ? Number(card.render.pitch || 0) + pitchCurve : 0
  };
}

function samplePreviewCurve(curve, percent) {
  const frames = Array.isArray(curve?.keyframes) ? curve.keyframes : [];
  if (!frames.length) return Number(curve?.defaultValue || 0);
  if (frames.length === 1) return Number(frames[0].value || 0);
  const t = clampNumber(percent, 0, 100, 0);
  if (t <= Number(frames[0].time || 0)) return Number(frames[0].value || 0);
  const last = frames[frames.length - 1];
  if (t >= Number(last.time || 0)) return Number(last.value || 0);
  for (let i = 1; i < frames.length; i += 1) {
    const prev = frames[i - 1];
    const next = frames[i];
    if (t <= Number(next.time || 0)) {
      if (curve?.mode === 'bezier') return samplePreviewBezier(prev, next, t);
      const start = Number(prev.time || 0);
      const span = Math.max(0.0001, Number(next.time || 0) - start);
      const alpha = (t - start) / span;
      return Number(prev.value || 0) + (Number(next.value || 0) - Number(prev.value || 0)) * alpha;
    }
  }
  return Number(last.value || 0);
}

function samplePreviewBezier(a, b, percent) {
  const x0 = Number(a.time || 0);
  const y0 = Number(a.value || 0);
  const x3 = Number(b.time || 0);
  const y3 = Number(b.value || 0);
  const x1 = clampNumber(x0 + Number(a.out?.x || 0), 0, 100, x0);
  const y1 = y0 + Number(a.out?.y || 0);
  const x2 = clampNumber(x3 + Number(b.in?.x || 0), 0, 100, x3);
  const y2 = y3 + Number(b.in?.y || 0);
  let bestDistance = Infinity;
  let bestValue = y0;
  for (let i = 0; i <= 24; i += 1) {
    const t = i / 24;
    const x = cubic1d(x0, x1, x2, x3, t);
    const distance = Math.abs(x - percent);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestValue = cubic1d(y0, y1, y2, y3, t);
    }
  }
  return bestValue;
}

function cubic1d(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3;
}

function clamp01(value, fallback = 1) {
  return clampNumber(value, 0, 1, fallback);
}

function interpolateHex(startHex, endHex, alpha, light = 15) {
  const start = hexToRgb(startHex);
  const end = hexToRgb(endHex);
  const factor = light < 0 ? 0.62 : 0.5 + clampNumber(light, 0, 15, 15) / 30;
  const r = clampNumber(start.r + (end.r - start.r) * alpha, 0, 255) * factor;
  const g = clampNumber(start.g + (end.g - start.g) * alpha, 0, 255) * factor;
  const b = clampNumber(start.b + (end.b - start.b) * alpha, 0, 255) * factor;
  return rgbToHex(r, g, b);
}

function hexToRgb(hex) {
  const text = /^#[0-9a-fA-F]{6}$/.test(String(hex || '')) ? String(hex).slice(1) : 'ffffff';
  const value = Number.parseInt(text, 16);
  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255
  };
}

function rgbToHex(r, g, b) {
  const toHex = (value) => Math.round(clampNumber(value, 0, 255)).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function seededRandom(seed) {
  let value = (Math.imul(Math.trunc(seed) || 1, 1664525) + 1013904223) >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function sampleEmitterPoint(card, rand) {
  const type = card.emitter.type;
  const offset = card.emitter.offset;
  if (type === 'point') return { ...offset };
  if (type === 'box') {
    const box = card.emitter.box;
    return {
      x: offset.x + (rand() - 0.5) * box.x,
      y: offset.y + (rand() - 0.5) * box.y,
      z: offset.z + (rand() - 0.5) * box.z
    };
  }
  if (type === 'sphere' || type === 'sphere_surface') {
    const radius = type === 'sphere' ? card.emitter.sphere.r : card.emitter.sphereSurface.r;
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const r = type === 'sphere' ? radius * Math.cbrt(rand()) : radius;
    return {
      x: offset.x + Math.sin(phi) * Math.cos(theta) * r,
      y: offset.y + Math.cos(phi) * r,
      z: offset.z + Math.sin(phi) * Math.sin(theta) * r
    };
  }
  if (type === 'line') {
    const dir = normalizeVector(card.emitter.line.dir);
    const t = (rand() - 0.5) * card.particle.countMax * card.emitter.line.step;
    return { x: offset.x + dir.x * t, y: offset.y + dir.y * t, z: offset.z + dir.z * t };
  }
  if (type === 'circle' || type === 'ring') {
    const radius = type === 'circle' ? card.emitter.circle.r : card.emitter.ring.r + (rand() - 0.5) * card.emitter.ring.thickness;
    const angle = rand() * Math.PI * 2;
    return { x: offset.x + Math.cos(angle) * radius, y: offset.y, z: offset.z + Math.sin(angle) * radius };
  }
  if (type === 'arc') {
    const arc = card.emitter.arc;
    const start = Math.min(arc.start, arc.end) * Math.PI / 180;
    const end = Math.max(arc.start, arc.end) * Math.PI / 180;
    const angle = start + (end - start) * rand() + arc.rotate * Math.PI / 180;
    return { x: offset.x + Math.cos(angle) * arc.r, y: offset.y, z: offset.z + Math.sin(angle) * arc.r };
  }
  if (type === 'spiral') {
    const spiral = card.emitter.spiral;
    const t = rand();
    const radius = spiral.startR + (spiral.endR - spiral.startR) * Math.pow(t, spiral.rBias);
    const angle = t * spiral.rotateSpeed * Math.PI * 8;
    return { x: offset.x + Math.cos(angle) * radius, y: offset.y + Math.pow(t, spiral.hBias) * spiral.height, z: offset.z + Math.sin(angle) * radius };
  }
  return { ...offset };
}

function sampleVelocity(card, rand) {
  const v = card.particle.velocity;
  const r = card.particle.velocityRandom;
  const speed = card.particle.speedMin + (card.particle.speedMax - card.particle.speedMin) * rand();
  return {
    x: (v.x + (rand() * 2 - 1) * r.x) * speed,
    y: (v.y + (rand() * 2 - 1) * r.y) * speed,
    z: (v.z + (rand() * 2 - 1) * r.z) * speed
  };
}

function normalizeVector(vector) {
  const length = Math.hypot(Number(vector.x || 0), Number(vector.y || 0), Number(vector.z || 0)) || 1;
  return { x: Number(vector.x || 0) / length, y: Number(vector.y || 0) / length, z: Number(vector.z || 0) / length };
}
</script>

<style scoped>
.generator-loading {
  min-height: var(--app-vh);
  display: grid;
  place-items: center;
  align-content: center;
  gap: 14px;
  color: var(--muted);
  background:
    radial-gradient(1100px 760px at 6% -6%, color-mix(in srgb, var(--accent) 10%, transparent), transparent 56%),
    var(--bg);
  font-size: 13px;
  font-weight: 600;
}

.generator-loading::before {
  content: "";
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow:
    -18px 0 0 color-mix(in srgb, var(--accent) 28%, transparent),
    18px 0 0 color-mix(in srgb, var(--accent) 28%, transparent);
  animation: generator-loading-pulse 900ms ease-in-out infinite;
}

@keyframes generator-loading-pulse {
  50% {
    background: color-mix(in srgb, var(--accent) 28%, transparent);
    box-shadow: -18px 0 0 var(--accent), 18px 0 0 var(--accent);
  }
}

@media (prefers-reduced-motion: reduce) {
  .generator-loading::before {
    animation: none;
  }
}

.generator-page {
  --generator-page-bg: var(--bg);
  --generator-text: var(--text);
  --generator-input-bg: var(--glass-sunken, var(--input-bg));
  height: var(--app-vh);
  min-height: 0;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 14px;
  padding: 12px;
  overflow: hidden;
  color: var(--generator-text);
  background: var(--generator-page-bg);
}

.generator-page,
.generator-page * {
  box-sizing: border-box;
}

.generator-page:is([data-theme^="glass-"], [data-theme^="corporate-"], [data-theme^="macos-vibrancy-"], [data-theme^="japanese-fresh-"], [data-theme^="claude-"]) {
  --bg-panel: var(--panel);
  --bg-panel-strong: var(--panel2);
  --bg-soft: var(--card2);
  --border: var(--line);
  --text-soft: var(--muted);
  --brand: var(--accent);
  --brand-2: var(--accent);
  background-repeat: no-repeat;
}

.generator-page :deep(.input),
.generator-page .input,
.generator-page select {
  width: 100%;
  min-width: 0;
  height: 40px;
  min-height: 40px;
  padding: 8px 10px;
  font-size: 13px;
  line-height: 1.25;
  background: var(--generator-input-bg);
  border-color: var(--control-border, var(--line2));
  color: var(--text);
}

.generator-page input[type='checkbox'],
.generator-page input[type='radio'] {
  width: 16px;
  height: 16px;
  min-width: 16px;
  min-height: 16px;
  margin: 0;
  padding: 0;
  accent-color: var(--brand);
}

.generator-page textarea {
  width: 100%;
  min-width: 0;
  min-height: 40px;
  padding: 8px 10px;
  font-size: 13px;
  line-height: 1.25;
  background: var(--generator-input-bg);
  border-color: var(--control-border, var(--line2));
  color: var(--text);
}

.generator-page :deep(.cp-select) {
  min-width: 0;
}

.generator-page :deep(.cp-select-trigger) {
  height: 40px;
  min-height: 40px;
  border-radius: var(--radius3);
  font-size: 13px;
}

.generator-page input[type='checkbox'] {
  width: 16px;
  height: 16px;
  min-height: 0;
  padding: 0;
  flex: 0 0 auto;
}

.generator-topbar,
.generator-workspace,
.generator-panel,
.panel-title-row,
.generator-actions,
.generator-brand,
.preview-title,
.preview-chips,
.row-actions,
.card-main {
  display: flex;
}

.generator-topbar {
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius, 16px);
  background: var(--bg-panel);
}

.generator-brand {
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.generator-brand > div {
  min-width: 0;
}

.generator-brand h1 {
  margin: 0;
  font-size: 18px;
}

.generator-context-label {
  color: var(--accent);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0;
  line-height: 1.2;
  text-transform: uppercase;
}

.generator-context-label {
  margin-bottom: 3px;
}

.generator-actions {
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.generator-workspace {
  display: grid;
  grid-template-columns: minmax(220px, var(--left-panel-width, 340px)) 8px minmax(160px, 1fr) 8px minmax(260px, var(--right-panel-width, 480px));
  height: auto;
  min-height: 0;
  gap: 0;
  align-items: stretch;
  overflow: hidden;
}

.generator-panel {
  border: 1px solid var(--border);
  border-radius: var(--radius, 16px);
  background: var(--bg-panel);
  min-height: 0;
}

.generator-left,
.generator-right {
  width: auto;
  flex: none;
  flex-direction: column;
  gap: 12px;
  overflow: auto;
  padding: 14px;
}

.generator-right {
  width: auto;
  gap: 16px;
  padding: 16px;
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
}

.generator-page :deep(.mc-autocomplete--scrubbable) {
  position: relative;
  display: flex;
  min-width: 0;
  width: 100%;
}

.generator-page :deep(.mc-autocomplete--scrubbable > .input) {
  padding-right: 27px;
}

.generator-page :deep(.mc-autocomplete-stepper) {
  position: absolute;
  inset: 1px 1px 1px auto;
  display: grid;
  grid-template-rows: 1fr 1fr;
  width: 24px;
  overflow: hidden;
  border-left: 1px solid var(--line, rgba(255, 255, 255, 0.1));
  border-radius: 0 var(--radius3, 10px) var(--radius3, 10px) 0;
  color: var(--muted, #808b99);
  cursor: ns-resize;
  touch-action: none;
  user-select: none;
}

.generator-page :deep(.mc-autocomplete-step) {
  display: grid;
  place-items: center;
  min-height: 0;
  background: color-mix(in srgb, var(--card2, #181f26) 82%, transparent);
}

.generator-page :deep(.mc-autocomplete-step + .mc-autocomplete-step) {
  border-top: 1px solid var(--line, rgba(255, 255, 255, 0.08));
}

.generator-page :deep(.mc-autocomplete-stepper:hover) {
  color: var(--text, #ecf0f5);
}

.generator-page :deep(.mc-autocomplete-stepper:hover .mc-autocomplete-step) {
  background: color-mix(in srgb, var(--accent, #8fa7b8) 14%, var(--card2, #181f26));
}

.generator-page :deep(.mc-autocomplete-step svg) {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

:global(html.generator-numeric-scrubbing),
:global(html.generator-numeric-scrubbing *) {
  cursor: ns-resize !important;
  user-select: none !important;
}

.generator-preview {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  flex-direction: column;
  padding: 12px;
}

.panel-resizer {
  width: 8px;
  cursor: col-resize;
  position: relative;
}

.panel-resizer::before {
  content: '';
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: 3px;
  width: 2px;
  border-radius: 999px;
  background: var(--border);
}

.panel-resizer:hover::before {
  background: var(--brand);
}

.panel-title-row,
.preview-title {
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.panel-title-row.compact {
  align-items: baseline;
}

.preview-chips {
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.left-block,
.editor-section {
  display: grid;
  gap: 10px;
  border-top: 1px solid var(--border);
  padding-top: 12px;
}

.generator-page .generator-right :deep(.emitter-inspector-stack .editor-section) {
  gap: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius2, 12px);
  background: var(--bg-soft);
  padding: 12px;
}

.block-title,
.section-title {
  font-weight: 700;
}

.left-tabs {
  display: grid;
  gap: 12px;
}

.left-tab-group {
  display: grid;
  gap: 6px;
}

.left-tab-group-title {
  color: var(--text-soft);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.left-tab-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.left-tabs button {
  min-height: 34px;
  border-radius: var(--radius3, 10px);
  border: 1px solid var(--border);
  background: var(--bg-soft);
  color: inherit;
}

.left-tabs button.active {
  border-color: var(--accent);
  background: var(--selection-fill, var(--card2));
  color: var(--accent-text, var(--text));
}

.emitter-list,
.curve-stack {
  display: grid;
  gap: 10px;
}

.curve-stack,
.axis-curve-box,
.axis-curve-content {
  min-width: 0;
  max-width: 100%;
}

.emitter-list {
  container-type: inline-size;
}

.emitter-list-card,
.queue-card,
.command-card {
  border: 1px solid var(--border);
  border-radius: var(--radius2, 10px);
  background: var(--bg-soft);
  padding: 8px 9px;
  display: grid;
  gap: 6px;
  transition: background var(--speed, 140ms) ease, border-color var(--speed, 140ms) ease,
    box-shadow var(--speed, 140ms) ease;
}

.emitter-list-card {
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  min-height: 58px;
}

.emitter-list-card .row-actions {
  grid-column: 2;
  grid-row: 1;
  align-self: center;
}

.emitter-list-card,
.queue-card {
  cursor: pointer;
}

.emitter-list-card:hover,
.queue-card:hover {
  border-color: var(--line2, rgba(255, 255, 255, 0.14));
  background: color-mix(in srgb, var(--bg-soft) 90%, var(--hover-veil, rgba(255, 255, 255, 0.04)));
}

.emitter-list-card.selected,
.queue-card.selected {
  border-color: color-mix(in srgb, var(--brand) 70%, transparent);
  box-shadow:
    inset 2px 0 0 var(--brand),
    0 0 0 1px color-mix(in srgb, var(--brand) 30%, transparent);
}

.emitter-list-card.disabled {
  opacity: 0.55;
}

.card-main {
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.card-main > div {
  min-width: 0;
}

.plain-input {
  width: 100%;
  height: auto;
  min-height: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font-weight: 700;
  padding: 1px 0;
  line-height: 1.2;
  text-overflow: ellipsis;
  overflow: hidden;
  white-space: nowrap;
}

.emitter-card-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  margin-top: 3px;
  line-height: 1.15;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sub,
.empty-state {
  color: var(--text-soft);
  font-size: 12px;
}

.compatibility-note {
  padding: 8px 10px;
  border-left: 3px solid var(--warning);
  border-radius: var(--radius3, 10px);
  color: var(--text);
  background: color-mix(in srgb, var(--warning) 8%, var(--card));
  font-size: 12px;
  line-height: 1.5;
}

.compatibility-note--error {
  border-left-color: var(--danger-border, var(--danger));
  color: var(--danger-text, var(--danger));
  background: var(--danger-wash, var(--card));
}

.row-actions {
  justify-content: flex-end;
  gap: 6px;
  flex-wrap: nowrap;
}

.icon-btn {
  width: 26px;
  height: 26px;
  min-width: 26px;
  min-height: 26px;
  border-radius: var(--radius3, 10px);
  border: 1px solid var(--border);
  background: var(--bg-soft);
  color: inherit;
  display: inline-grid;
  place-items: center;
  padding: 0;
  line-height: 1;
}

.emitter-toggle {
  width: 18px;
  height: 18px;
  min-width: 18px;
  min-height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border-radius: var(--radius3, 10px);
  font-size: 10px;
  line-height: 1;
}

.icon-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.field,
.field-pack,
.mini-field {
  display: grid;
  gap: 6px;
  min-width: 0;
}

.field span,
.vector-row > span,
.mini-field span,
.generator-page :deep(.bindable-field > span) {
  color: var(--text-soft);
  font-size: 12px;
  line-height: 1.25;
}

.grid2,
.grid3,
.grid4 {
  display: grid;
  gap: 8px;
}

.grid2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.grid3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.grid4 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.base-param-grid {
  align-items: end;
}

.emitter-card-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.duplicate-sign-badge {
  border: 1px solid var(--warning);
  border-radius: var(--radius3, 10px);
  background: var(--card);
  color: var(--warning);
  padding: 1px 4px;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.2;
}

.external-parameter-grid {
  align-items: start;
}

.gpu-parameter-panel {
  display: grid;
  gap: 10px;
  padding: 12px 2px;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}

.gpu-enable-control {
  min-height: 24px;
  font-weight: 700;
}

.gpu-parameter-options {
  display: grid;
  gap: 10px;
}

.external-parameter-option .check-row {
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.duplicate-sign-field :deep(.input) {
  border-color: var(--warning);
}

.duplicate-sign-message {
  color: var(--warning);
  font-size: 11px;
  line-height: 1.3;
}

.command-param-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px;
}

.parameter-editor {
  display: grid;
  gap: 10px;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius2, 12px);
  background: var(--bg-soft);
}

.parameter-editor-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: end;
}

.parameter-name-field {
  min-width: 0;
}

.parameter-delete {
  white-space: nowrap;
}

.parameter-field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.parameter-codec {
  width: fit-content;
}

.bindable-field {
  min-width: 0;
  position: relative;
}

.bindable-field:focus-within {
  z-index: 400;
}

.bindable-field :deep(.bindable-single-input) {
  width: 100%;
  min-width: 0;
}

.bindable-control {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(92px, 116px);
  gap: 6px;
  align-items: center;
}

.bindable-control.no-binding {
  grid-template-columns: minmax(0, 1fr);
}

.binding-select {
  min-width: 0;
  font-size: 12px;
}

.generator-page :deep(.mc-autocomplete) {
  position: relative;
  min-width: 0;
  z-index: 1;
}

.generator-page :deep(.mc-autocomplete:focus-within) {
  z-index: 500;
}

.generator-page :deep(.mc-autocomplete > .input) {
  width: 100%;
}

.generator-page :deep(.mc-autocomplete--invalid > .input),
.generator-page :deep(.mc-autocomplete > .input.invalid) {
  border-color: var(--danger-border, var(--danger));
}

.generator-page :deep(.binding-validation) {
  margin-top: 4px;
  color: var(--danger-text, var(--danger));
  font-size: 11px;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

:global(body .generator-autocomplete-listbox.mc-suggestions) {
  --suggestion-surface: var(--solid, #171d23);
  --suggestion-text: var(--text, #ecf0f5);
  --suggestion-detail: color-mix(in srgb, var(--suggestion-text) 60%, var(--muted, #bac3ce));
  position: fixed;
  z-index: 100000;
  max-width: calc(100vw - 16px);
  overflow-x: hidden;
  overflow-y: auto;
  border: 1px solid var(--line2, rgba(255, 255, 255, 0.14));
  border-radius: var(--radius2, 10px);
  background: var(--suggestion-surface);
  color: var(--suggestion-text);
  backdrop-filter: none;
  box-shadow: var(--elev-2, 0 16px 36px rgba(0, 0, 0, 0.38));
  padding: 3px;
  font-family: inherit;
}

:global(.generator-autocomplete-listbox .mc-suggestion) {
  appearance: none;
  width: 100%;
  height: 40px;
  min-height: 40px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
  border: 0;
  border-radius: var(--radius3, 10px);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12px;
  text-align: left;
  padding: 6px 9px;
  margin: 0;
  box-shadow: none;
  transform: none;
  cursor: pointer;
}

:global(.generator-autocomplete-listbox .mc-suggestion.active),
:global(.generator-autocomplete-listbox .mc-suggestion:hover) {
  background: color-mix(in srgb, var(--accent, #58acf0) 14%, var(--suggestion-surface));
  box-shadow: inset 2px 0 var(--accent, #58acf0);
}

:global(.generator-autocomplete-listbox .mc-suggestion-main),
:global(.generator-autocomplete-listbox .mc-suggestion-kind),
:global(.generator-autocomplete-listbox .mc-suggestion-label) {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

:global(.generator-autocomplete-listbox .mc-suggestion-meta) {
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}

:global(.generator-autocomplete-listbox .mc-suggestion-kind) {
  color: var(--suggestion-detail);
  font-weight: 600;
  font-size: 10px;
}

:global(.generator-autocomplete-listbox .mc-suggestion-label) {
  color: var(--suggestion-detail);
  font-size: 11px;
}

.generator-page :deep(.bindable-vector-row) {
  display: grid;
  grid-template-columns: 86px minmax(0, 1fr);
  gap: 8px;
  align-items: start;
}

.generator-page :deep(.bindable-vector-row .bindable-vector-grid) {
  display: grid;
  gap: 8px;
  min-width: 0;
  container: emitter-vector-controls / inline-size;
}

.generator-page :deep(.bindable-vector-row .vector-label) {
  color: var(--text-soft);
  font-size: 12px;
  line-height: 1.25;
  padding-top: 4px;
}

.generator-page :deep(.bindable-vector-row .bindable-vector-head) {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px 8px;
  align-items: end;
  justify-content: stretch;
}

.generator-page :deep(.bindable-vector-row .vector-kind) {
  grid-column: 1;
  grid-row: 1;
  color: var(--text-soft);
  font-size: 12px;
  line-height: 1.2;
  justify-self: start;
  white-space: nowrap;
}

.generator-page :deep(.bindable-vector-row .mode-select) {
  grid-column: 1;
  grid-row: 2;
  width: 132px;
  max-width: 100%;
  min-width: 0;
  font-size: 12px;
}

.generator-page :deep(.bindable-vector-row .cp-select:has(.mode-select)) {
  grid-column: 1;
  grid-row: 2;
  width: 132px;
  max-width: 100%;
  min-width: 0;
}

.generator-page :deep(.bindable-vector-row .bindable-axis-grid) {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
  gap: 8px;
  min-width: 0;
}

.generator-page :deep(.bindable-vector-row .axis-number),
.generator-page :deep(.bindable-vector-row .axis-expression) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
  align-items: end;
  min-width: 0;
}

.generator-page :deep(.bindable-vector-row .axis-chip) {
  color: var(--text-soft);
  font-size: 12px;
  line-height: 1.2;
  text-align: left;
}

.generator-page :deep(.bindable-vector-row .bindable-single-expression) {
  display: grid;
  grid-template-columns: minmax(180px, 1fr);
  min-width: 0;
}

.generator-page :deep(.bindable-vector-row .bindable-color-constant) {
  display: grid;
  gap: 8px;
  align-items: end;
  min-width: 0;
  width: 100%;
  max-width: 100%;
  container: generator-color / inline-size;
}

.generator-page :deep(.bindable-vector-row .color-main-row) {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr);
  gap: 8px;
  align-items: end;
  min-width: 0;
}

.generator-page :deep(.bindable-vector-row .color-channel-grid) {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  min-width: 0;
}

.generator-page :deep(.bindable-vector-row .color-picker-input) {
  width: 44px;
  min-width: 44px;
  height: 40px;
  min-height: 40px;
  padding: 3px;
}

.generator-page :deep(.bindable-vector-row .color-text-input) {
  min-width: 0;
}

.generator-page :deep(.bindable-color-vector-row .color-channel-number) {
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
}

.generator-page :deep(.bindable-color-vector-row .color-channel-number .input) {
  min-width: 0;
  padding-left: 4px;
  padding-right: 4px;
  text-align: center;
}

.compact-field-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.vector-row {
  display: grid;
  grid-template-columns: 86px repeat(3, minmax(0, 1fr));
  gap: 8px;
  align-items: end;
}

.color-input {
  min-height: 42px;
  padding: 4px;
}

.check-row,
.curve-option-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.inline-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}

.axis-curve-content {
  display: grid;
  gap: 10px;
}

.variable-automation {
  margin-top: 10px;
  border-top: 1px solid var(--line);
  padding-top: 8px;
}

.variable-automation > summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  cursor: pointer;
  color: var(--text-soft);
  font-size: 12px;
}

.variable-automation-body {
  display: grid;
  gap: 9px;
  margin-top: 10px;
}


.axis-curve-box {
  border: 1px solid var(--border);
  border-radius: var(--radius2, 12px);
  background: var(--bg-soft);
  padding: 8px;
}

.axis-curve-box > summary {
  cursor: pointer;
  color: var(--text-soft);
  font-size: 12px;
  font-weight: 700;
}

.axis-curve-content {
  margin-top: 10px;
}

.chip {
  border-radius: 999px;
  border: 1px solid var(--border);
  background: rgba(148, 163, 184, 0.12);
  color: var(--text-soft);
  padding: 6px 10px;
  font-size: 12px;
}

.generator-canvas {
  flex: 1 1 auto;
  min-height: 0;
  margin-top: 10px;
}

.preview-error-overlay {
  position: absolute;
  right: 14px;
  bottom: 14px;
  z-index: 20;
  display: grid;
  gap: 6px;
  width: min(360px, calc(100% - 28px));
  max-height: 35%;
  overflow: auto;
  border: 1px solid var(--danger-border, var(--danger));
  border-radius: var(--radius2, 12px);
  background: var(--danger-wash, var(--solid, var(--card)));
  color: var(--danger-text, var(--danger));
  padding: 9px 10px;
  font-size: 12px;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.32);
}

.preview-error-overlay ul {
  display: grid;
  gap: 4px;
  margin: 0;
  padding-left: 16px;
}

.preview-warning-overlay {
  position: absolute;
  top: 64px;
  right: 14px;
  z-index: 19;
  display: grid;
  gap: 6px;
  width: min(360px, calc(100% - 28px));
  max-height: 35%;
  overflow: auto;
  border: 1px solid var(--warning);
  border-radius: var(--radius2, 12px);
  background: var(--solid, var(--card));
  color: var(--text);
  padding: 9px 10px;
  font-size: 12px;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.24);
}

.preview-warning-overlay ul {
  display: grid;
  gap: 4px;
  margin: 0;
  padding-left: 16px;
}

.generator-canvas :deep(.preview-host),
.generator-canvas :deep(.preview-host--bare),
.generator-canvas :deep(.preview-canvas) {
  width: 100%;
  height: 100%;
  min-height: 0;
  border-radius: var(--radius2, 12px);
}

.generator-code-page {
  min-width: 0;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.code-panel-wide {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  padding: 14px;
  flex-direction: column;
  gap: 12px;
}

.kotlin-output {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  max-height: none;
  overflow: auto;
  border-radius: var(--radius2, 12px);
  border: 1px solid var(--border);
  background: var(--bg-panel-strong);
  padding: 14px;
  font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
  white-space: pre;
}

.kotlin-output :deep(.tok-kw) { color: var(--code-kw, var(--text)); }
.kotlin-output :deep(.tok-str) { color: var(--code-str, var(--text)); }
.kotlin-output :deep(.tok-com) { color: var(--code-com, var(--muted)); }
.kotlin-output :deep(.tok-num) { color: var(--code-num, var(--text)); }
.kotlin-output :deep(.tok-fn) { color: var(--code-fn, var(--text)); }
.kotlin-output :deep(.tok-type) { color: var(--code-type, var(--text)); }

.code-textarea {
  min-height: 180px;
  resize: vertical;
}

.code-textarea.compact {
  min-height: 84px;
}

@media (max-width: 1180px) {
  .generator-page:not(.coo-dock-enabled) {
    height: auto;
    min-height: var(--app-vh);
    grid-template-rows: auto;
    overflow: visible;
  }

  .generator-workspace {
    display: flex;
    height: auto;
    flex-direction: column;
    min-height: auto;
    overflow: visible;
    gap: 12px;
  }

  .panel-resizer {
    display: none;
  }

  .generator-left,
  .generator-right {
    width: 100%;
    flex-basis: auto;
  }

  .generator-preview {
    min-height: 560px;
    flex: 0 0 auto;
  }

  .generator-canvas :deep(.preview-host),
  .generator-canvas :deep(.preview-host--bare),
  .generator-canvas :deep(.preview-canvas) {
    height: 500px;
    min-height: 500px;
  }
}

@container (max-width: 280px) {
  .emitter-list-card {
    grid-template-columns: minmax(0, 1fr);
    align-items: stretch;
  }

  .emitter-list-card .row-actions {
    grid-column: 1;
    grid-row: 2;
  }
}

@media (max-width: 720px) {
  .generator-topbar,
  .generator-brand,
  .preview-title {
    align-items: flex-start;
    flex-direction: column;
  }

  .generator-topbar,
  .generator-brand,
  .generator-actions,
  .generator-workspace,
  .generator-left,
  .generator-preview,
  .generator-right {
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }

  .grid2,
  .grid3,
  .grid4,
  .compact-field-grid,
  .command-param-grid,
  .parameter-field-grid,
  .bindable-vector-row {
    grid-template-columns: 1fr;
  }

  .generator-actions {
    justify-content: flex-start;
  }

  .generator-page :deep(.bindable-vector-row .bindable-axis-grid),
  .generator-page :deep(.bindable-vector-row .color-channel-grid) {
    grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
  }

  .vector-row {
    grid-template-columns: 86px repeat(3, minmax(0, 1fr));
  }

  .generator-canvas :deep(.preview-host),
  .generator-canvas :deep(.preview-host--bare),
  .generator-canvas :deep(.preview-canvas) {
    height: 420px;
    min-height: 420px;
  }
}
@container generator-color (max-width: 239px) {
  .generator-page :deep(.bindable-vector-row .color-channel-grid) {
    grid-template-columns: minmax(0, 1fr) !important;
  }
}

.path-tree { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 8px; }
.path-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; flex: 0 0 auto; padding: 0; }
.path-toolbar > :deep(.numeric-input) { width: 72px; }
.path-toolbar .field { width: 110px; }
.generator-workspace { display: grid; grid-template-columns: minmax(200px, min(var(--object-width), 22%)) 16px minmax(0, 1fr) 16px minmax(320px, min(var(--dock-width), 34%)); grid-template-rows: minmax(0, 1fr); gap: 0; border: 0; overflow: visible; }
.generator-preview { grid-column: 3; grid-row: 1; }
.generator-left { grid-column: 1; grid-row: 1; }
.generator-right { grid-column: 5; grid-row: 1; }
.generator-workspace > .generator-dock { border: 0; padding: 0; overflow: visible; display: block; background: transparent; }
.generator-preview :deep(.dock-window) { position: relative; container-type: inline-size; }
.generator-preview :deep(.dock-window.is-floating) { position: fixed; }
.generator-preview :deep(.dock-toolbar) { position: absolute; top: 8px; left: 8px; right: 8px; z-index: 12; display: flex; align-items: stretch; gap: 6px; flex-wrap: wrap; }
.generator-preview :deep(.dock-header) { flex: 0 0 auto; white-space: nowrap; border: 1px solid var(--line); border-radius: var(--radius2); min-height: 36px; padding: 3px 6px; gap: 6px; font-size: 12px; }
.generator-preview :deep(.dock-content) { position: relative; overflow: hidden; scrollbar-gutter: auto; padding: 0; gap: 0; height: 100%; }
.generator-preview :deep(.dock-grip) { margin-right: 2px; gap: 4px; }
.generator-preview :deep(.generator-canvas) { position: absolute; inset: 0; width: 100%; height: 100%; min-height: 0; margin: 0; border: 0; border-radius: 0; }
.generator-preview :deep(.preview-host), .generator-preview :deep(.preview-host--bare), .generator-preview :deep(.preview-canvas) { height: 100%; min-height: 0; border: 0; border-radius: 0; }
/* Keep the theme backing off the composited WebGL canvas so a light frame cannot stay cached under glass. */
.generator-page .generator-preview :deep(.preview-host) { background: var(--glass-base, var(--panel2)); box-shadow: none; }
.generator-page .generator-preview :deep(.preview-canvas) { background: transparent; box-shadow: none; }
.generator-preview :deep(.collision-selection-box) {
  position: absolute; pointer-events: none; z-index: 10;
  border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 15%, transparent);
}
.viewport-island { flex: 0 0 auto; max-width: 100%; overflow-x: auto; scrollbar-width: thin; border: 1px solid var(--line); border-radius: var(--radius2); padding: 3px 6px; }
.generator-preview .preview-title { width: max-content; flex-direction: row; flex-wrap: nowrap; justify-content: flex-start; }
.generator-preview .preview-chips { min-width: max-content; }
.generator-preview .path-toolbar { width: max-content; flex-wrap: nowrap; gap: 6px; height: auto; min-height: 0; padding: 3px 6px; font-size: 12px; }
.generator-preview :deep(.dock-toolbar .btn) { min-height: 28px; height: 28px; padding: 0 7px; font-size: 12px; }
.generator-preview :deep(.dock-toolbar .icon-tool) { width: 28px; padding: 0; }
.generator-preview :deep(.dock-toolbar .view-switch .btn) { min-width: 54px; }
.generator-preview :deep(.dock-toolbar .preview-chips) { gap: 4px; }
.generator-preview :deep(.dock-toolbar .preview-rate),
.generator-preview :deep(.dock-toolbar .path-reference) { gap: 4px; }
.generator-preview :deep(.dock-toolbar .numeric-input) { width: 62px; }
.generator-preview :deep(.dock-toolbar .numeric-input__field) { height: 28px; min-height: 28px; padding: 3px 21px 3px 6px; font-size: 12px; }
.generator-preview :deep(.dock-toolbar .numeric-input__stepper) { width: 18px; }
.generator-preview :deep(.dock-toolbar .cp-select) { min-width: 88px; }
.generator-preview :deep(.dock-toolbar .cp-select-trigger) { height: 28px; min-height: 28px; padding: 0 22px 0 6px; font-size: 12px; }
.generator-preview :deep(.dock-toolbar .check-row) { gap: 4px; white-space: nowrap; }
.generator-preview :deep(.dock-toolbar input[type='checkbox']) { width: 14px; height: 14px; }
.path-toolbar > * { flex-shrink: 0; }
.generator-workspace > .panel-resizer { touch-action: none; background: transparent; border: 0; border-radius: var(--radius3); }
.panel-resizer { display: block; }
.panel-resizer::before { top: 50%; bottom: auto; left: 6px; width: 4px; height: 36px; transform: translateY(-50%); background: var(--line); }
.panel-resizer:focus-visible::before { background: var(--accent); }
.panel-resizer--objects { grid-column: 2; grid-row: 1; width: 16px; cursor: col-resize; }
.panel-resizer--width { grid-column: 4; grid-row: 1; width: 16px; cursor: col-resize; }
.panel-resizer:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.preview-title { justify-content: flex-end; }
.preview-chips { justify-content: flex-end; gap: 6px; flex-wrap: nowrap; }
.preview-chips .btn { min-height: 32px; white-space: nowrap; }
.preview-stat { color: var(--text-soft); font-size: 12px; white-space: nowrap; padding: 0 4px; font-variant-numeric: tabular-nums; }
.preview-footer { position: absolute; z-index: 10; left: 10px; right: 10px; bottom: 10px; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; pointer-events: none; }
.preview-stats { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; max-width: 100%; padding: 4px 6px; border: 1px solid var(--line); border-radius: var(--radius2); }
.preview-context { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; max-width: 100%; padding: 4px 8px; border: 1px solid var(--line); border-radius: var(--radius2); color: var(--text); font-size: 12px; }
.preview-solo { display: flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; }
.preview-solo span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.preview-solo button { flex: none; pointer-events: auto; }
.emitter-solo[aria-pressed="true"] { color: var(--accent); }
.path-workspace-switch { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 8px; }
.preview-rate, .path-reference { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; white-space: nowrap; }
.preview-rate :deep(.numeric-input), .path-reference :deep(.numeric-input) { width: 84px; }
.icon-tool { display: inline-grid; place-items: center; width: 32px; height: 32px; padding: 0; }
.path-toolbar .field { display: flex; align-items: center; width: auto; }
.path-toolbar .field > span { flex: 0 0 auto; white-space: nowrap; width: auto; min-width: auto; }
.path-toolbar .field :deep(.cp-select) { min-width: 112px; }
.inspector-categories { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; border-bottom: 1px solid var(--line); padding-bottom: 8px; }
.emitter-inspector-stack,
.generator-path-window :deep(.path-inspector) {
  --inspector-label-width: clamp(78px, 25%, 144px);
  --inspector-column-gap: var(--island-gap, 12px);
  container: emitter-inspector / inline-size;
  display: grid;
  gap: var(--island-gap, 12px);
  min-width: 0;
}

.emitter-inspector-stack :deep(:is(.grid2, .grid3, .grid4, .compact-field-grid, .command-param-grid, .parameter-field-grid, .tick-fields)) {
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
}

.emitter-inspector-stack :deep(:is(.field, .mini-field):has(> span:first-child)),
.emitter-inspector-stack :deep(:is(.editor-section, .external-parameter-option, .collapsible-card__body-inner, .gpu-parameter-panel, .grid2, .grid3, .grid4) > label.check-row:has(> input[type='checkbox']:only-child)),
.generator-path-window :deep(.path-inspector .field) {
  display: grid;
  grid-template-columns: var(--inspector-label-width) minmax(0, 1fr);
  align-items: start;
  column-gap: var(--inspector-column-gap);
  row-gap: 6px;
}

.emitter-inspector-stack :deep(:is(.field, .mini-field):has(> span:first-child) > span:first-child),
.emitter-inspector-stack :deep(.bindable-vector-row > .vector-label),
.generator-path-window :deep(.path-inspector .field > span:first-child) {
  grid-column: 1;
  align-self: start;
  overflow-wrap: anywhere;
  padding-block-start: 7px;
}

.emitter-inspector-stack :deep(:is(.field, .mini-field):has(> span:first-child) > :not(:first-child)),
.generator-path-window :deep(.path-inspector .field > :not(:first-child)) {
  grid-column: 2;
  min-width: 0;
}

.base-param-grid > .particle-preview-field {
  grid-template-columns: var(--inspector-label-width) minmax(0, 1fr) auto;
  column-gap: var(--inspector-column-gap);
}
.base-param-grid > .particle-preview-field > :deep(.field.bindable-field) {
  grid-column: 1 / 3;
  grid-template-columns: subgrid;
}

.emitter-inspector-stack :deep(.builder-link .builder-actions) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--control-gap, 8px);
  overflow-wrap: anywhere;
}

.emitter-inspector-stack :deep(.field > input[type='checkbox']),
.emitter-inspector-stack :deep(:is(.editor-section, .external-parameter-option, .collapsible-card__body-inner, .gpu-parameter-panel, .grid2, .grid3, .grid4) > label.check-row:has(> input[type='checkbox']:only-child) > input),
.generator-path-window :deep(.path-inspector label.field > input[type='checkbox']) {
  justify-self: start;
  align-self: center;
}

.emitter-inspector-stack :deep(.field > input[type='checkbox']) {
  margin-inline: 0;
}

.emitter-inspector-stack :deep(:is(.editor-section, .external-parameter-option, .collapsible-card__body-inner, .gpu-parameter-panel, .grid2, .grid3, .grid4) > label.check-row:has(> input[type='checkbox']:only-child) > input) {
  order: 1;
}

.emitter-inspector-stack :deep(.bindable-vector-row .bindable-single-expression) {
  grid-template-columns: minmax(0, 1fr);
}

.emitter-inspector-stack :deep(.bindable-vector-row) {
  display: flex;
  flex-wrap: wrap;
  column-gap: var(--inspector-column-gap);
}

.emitter-inspector-stack :deep(.bindable-vector-row > .vector-label) {
  flex: 0 1 var(--inspector-label-width);
}

.emitter-inspector-stack :deep(.bindable-vector-row > .bindable-vector-grid) {
  flex: 1 1 240px;
}

.emitter-inspector-stack :deep(.appearance-color-row) {
  display: grid;
  grid-template-columns: var(--inspector-label-width) minmax(0, 1fr);
}

.appearance-pose :deep(.template-grid) {
  grid-template-columns: minmax(0, 1fr);
}

.emitter-inspector-stack :deep(.appearance-color-head) {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(92px, 36%, 120px);
  align-items: center;
  gap: var(--control-gap, 8px);
}

.emitter-inspector-stack :deep(.appearance-color-head .color-main-row) {
  max-width: 208px;
}

.emitter-inspector-stack :deep(.appearance-color-head .cp-select:has(.mode-select)) {
  grid-column: 2;
  grid-row: auto;
  width: 100%;
}

.generator-path-window :deep(.path-binding) {
  margin-inline-start: calc(var(--inspector-label-width) + var(--inspector-column-gap));
}

@container emitter-inspector (max-width: 250px) {
  .base-param-grid > .particle-preview-field { grid-template-columns: minmax(0, 1fr) auto; }
  .base-param-grid > .particle-preview-field > :deep(.field.bindable-field) {
    grid-column: 1;
    grid-template-columns: minmax(0, 1fr);
  }
  .emitter-inspector-stack :deep(:is(.field, .mini-field):has(> span:first-child)),
  .emitter-inspector-stack :deep(.appearance-color-row),
  .generator-path-window :deep(.path-inspector .field:not(.path-toggle)) {
    grid-template-columns: minmax(0, 1fr);
  }

  .emitter-inspector-stack :deep(:is(.field, .mini-field):has(> span:first-child) > :not(:first-child)),
  .generator-path-window :deep(.path-inspector .field:not(.path-toggle) > :not(:first-child)) {
    grid-column: 1;
  }

  .emitter-inspector-stack :deep(:is(.field, .mini-field):has(> span:first-child) > span:first-child),
  .emitter-inspector-stack :deep(.bindable-vector-row > .vector-label),
  .generator-path-window :deep(.path-inspector .field > span:first-child) {
    padding-block-start: 0;
  }

  .generator-path-window :deep(.path-binding) {
    margin-inline-start: 0;
  }
}

@container emitter-vector-controls (max-width: 240px) {
  .emitter-inspector-stack :deep(.appearance-color-head) {
    grid-template-columns: minmax(0, 1fr);
  }

  .emitter-inspector-stack :deep(.appearance-color-head .cp-select:has(.mode-select)) {
    grid-column: 1;
    width: min(120px, 100%);
  }
}

@container (max-width: 170px) {
  .emitter-inspector-stack :deep(.vector-input__grid),
  .generator-path-window :deep(.vector-input__grid) {
    grid-template-columns: minmax(0, 1fr);
  }
}

@container emitter-vector-controls (max-width: 170px) {
  .emitter-inspector-stack :deep(.bindable-vector-row .bindable-axis-grid) {
    grid-template-columns: minmax(0, 1fr) !important;
  }
}

.generator-left .emitter-list-card {
  border: 1px solid var(--line);
  border-radius: var(--radius3);
  background: var(--panel);
  padding: var(--editor-island-pad, 10px);
  gap: var(--control-gap, 8px);
}
.generator-left .emitter-list-card:hover { background: var(--card2); }
.generator-left .emitter-list-card.selected {
  border-color: color-mix(in srgb, var(--accent) 36%, var(--line));
  background: color-mix(in srgb, var(--accent) 6%, var(--panel));
  box-shadow: inset 2px 0 var(--accent);
}
.generator-left .emitter-list-card .plain-input:not(:focus) {
  background: transparent;
  border-color: transparent;
  box-shadow: none;
}
.generator-left .emitter-list { gap: var(--control-gap, 8px); }
.generator-left .left-block { padding-top: 6px; gap: 6px; }
.death-event-tree {
  border-inline-start: 2px solid color-mix(in srgb, var(--accent) 55%, var(--line));
  padding-inline-start: 10px;
}
.death-event-tree__heading {
  display: grid;
  gap: 3px;
}
.death-event-node {
  display: grid;
  gap: 2px;
  padding: 9px 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius2);
  background: color-mix(in srgb, var(--accent) 5%, var(--card2));
}
.death-event-node--root {
  border-color: color-mix(in srgb, var(--accent) 35%, var(--line));
}
.death-event-node .sub {
  margin: 0;
}
.tree-path-row, .tree-point-row { text-align: left; background: transparent; border: 0; border-radius: var(--radius3); color: var(--text); padding: 5px 8px; min-height: 28px; cursor: pointer; }
.tree-point-row { display: flex; align-items: center; gap: 8px; min-height: 38px; padding: 8px 10px; border: 1px solid var(--line); border-radius: var(--radius2); background: var(--card2); }
.tree-point-row.selected { border-color: color-mix(in srgb, var(--accent) 60%, var(--line)); }
.tree-point-row:hover { border-color: var(--line2); }
.tree-point-row:focus-visible, .path-tree:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.tree-point-row .shared-icon { color: var(--muted); }
.tree-point-row.selected .shared-icon { color: var(--accent); }
.tree-point-row.selected, .tree-point-row--active { background: color-mix(in srgb, var(--accent) 16%, transparent); }
.path-tree { display: flex; flex-direction: column; gap: 6px; }
.anchor-list-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 0; }
.anchor-list-header strong { display: flex; align-items: center; gap: 8px; }
.anchor-list-actions { display: flex; gap: 4px; }
.anchor-list-actions .icon-tool { width: 28px; height: 28px; min-height: 28px; }
.preview-warning-overlay,
.preview-error-overlay { position: static; width: 100%; max-height: 64px; margin: 0; overflow: auto; pointer-events: auto; }
@container (max-width: 650px) {
  .generator-preview :deep(.dock-toolbar) { display: grid; grid-template-columns: max-content minmax(0, 1fr); }
  .generator-preview .preview-title { min-width: 0; }
  .generator-preview .path-toolbar { grid-column: 1 / -1; }
}
@container (max-width: 530px) {
  .generator-preview :deep(.dock-toolbar) { align-items: start; }
  .generator-page[data-path-workspace] .generator-preview :deep(.dock-toolbar) { grid-template-columns: minmax(0, 1fr); }
  .generator-preview .preview-chips { min-width: 0; flex-wrap: wrap; justify-content: flex-start; }
  .generator-preview .path-toolbar { flex-wrap: wrap; }
}
@media (max-width: 960px) {
  .generator-workspace { display: flex; flex-direction: column; overflow: visible; gap: 12px; }
  .generator-preview { order: 0; height: 560px; min-height: 560px; flex: 0 0 auto; }
  .generator-left { order: 1; height: 260px; max-height: none; flex: 0 0 auto; }
  .generator-right { order: 2; height: 720px; max-height: none; flex: 0 0 auto; }
  .panel-resizer { display: none; }
  .generator-canvas { height: 320px; flex: 0 0 320px; }
  .generator-canvas :deep(.preview-canvas) { height: 100%; min-height: 0; }
  .generator-brand h1 { font-size: 20px; }
}

.generator-page > .generator-topbar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(max-content, 1fr);
  align-items: center;
  gap: var(--control-gap, 8px);
}
.generator-topbar .generator-brand { flex-direction: row; align-items: center; }
.generator-brand .icon-tool { flex: 0 0 32px; }
.generator-brand h1, .inspector-emitter-name {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.generator-brand .generator-context-label { color: var(--muted); }
.generator-page > :deep(.coo-docking-workspace) { height: auto; margin: 0; }
.generator-page-modes { display: flex; gap: 4px; }
.generator-page-modes .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
.generator-topbar .compact-panel-switch { grid-column: 1 / -1; }
.coo-dock-content:is(.generator-left, .generator-right) :deep(.dock-toolbar) { display: none; }
.generator-left :deep(.dock-content) { gap: var(--island-gap, 12px); padding: var(--island-gap, 12px); }
.generator-browser { display: grid; gap: var(--island-gap, 12px); }
.generator-browser-group { display: grid; gap: 2px; }
.generator-browser-group h2 {
  margin: 0 8px 4px;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.3;
  font-weight: 600;
}
.generator-browser-item {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto;
  min-height: 30px;
  align-items: center;
  gap: var(--control-gap, 8px);
  border: 1px solid transparent;
  border-radius: var(--radius3);
  background: transparent;
  color: var(--text);
  text-align: start;
  font: inherit;
  font-size: 12px;
  padding: 4px 8px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.generator-browser-item :is(.shared-icon, .generator-browser-count) { color: var(--muted); }
.generator-browser-item:hover { background: var(--hover-veil); }
.generator-browser-item[aria-current="true"] {
  border-color: color-mix(in srgb, var(--accent) 30%, var(--line));
  background: color-mix(in srgb, var(--accent) 13%, var(--panel));
  box-shadow: inset 2px 0 var(--accent);
}
.generator-browser-item[aria-current="true"] .shared-icon { color: var(--accent); }
.generator-browser-item:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.generator-browser-count { font-variant-numeric: tabular-nums; }
.generator-browser-context:not(:empty) { border-top: 1px solid var(--line); padding-top: var(--island-gap, 12px); }
.emitter-objects { display: grid; gap: var(--control-gap, 8px); }
.emitter-objects-header, .emitter-objects-title { display: flex; align-items: center; gap: var(--control-gap, 8px); }
.emitter-objects-header {
  justify-content: space-between;
  min-height: 32px;
  padding-inline: var(--control-gap, 8px) 2px;
}
.emitter-objects-title h2 { margin: 0; font-size: 13px; font-weight: 650; }
.emitter-objects-title .generator-browser-count { color: var(--muted); font-size: 12px; }
.generator-left .emitter-list-card { grid-template-columns: minmax(0, 1fr); }
.emitter-list-card .card-main { gap: var(--control-gap, 8px); }
.emitter-list-card .card-main > div { flex: 1; }
.emitter-tools { grid-area: 2 / 1; display: grid; grid-template-rows: 1fr; }
.generator-left .emitter-list-card .row-actions {
  grid-area: 1 / 1;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--line);
}
.emitter-list-card .icon-btn { display: inline-grid; place-items: center; flex: 0 0 26px; width: 26px; height: 26px; padding: 0; }
.emitter-detail-heading .panel-title-row { flex-wrap: nowrap; }
.coo-dock-content.generator-preview { min-height: 0; height: 100%; }
.coo-dock-content.generator-preview :deep(.generator-canvas) { height: 100%; min-height: 0; }

@media (prefers-reduced-motion: no-preference) {
  html[data-motion="full"] .generator-browser-item {
    transition: background-color 160ms, color 160ms, box-shadow 180ms, scale 160ms var(--ui-motion-enter);
  }
  html[data-motion="full"] .generator-browser-item .shared-icon {
    transition: translate 220ms var(--ui-motion-enter), color 160ms;
  }
  html[data-motion="full"] .generator-browser-item[aria-current] .shared-icon { translate: 3px 0; }
  html[data-motion="full"] .generator-browser-item:active { scale: .97; }
  html[data-motion="full"] .generator-browser-context,
  html[data-motion="full"] .path-inspector,
  html[data-motion="full"] .path-inspector :deep(> .collapsible-card),
  html[data-motion="full"] .path-inspector :deep(> .anchor-editor),
  html[data-motion="full"] .emitter-list-card,
  html[data-motion="full"] .command-card,
  html[data-motion="full"] .parameter-editor,
  html[data-motion="full"] .variable-automation-body,
  html[data-motion="full"] .gpu-parameter-options,
  html[data-motion="full"] .command-param-grid {
    transition: opacity 190ms, translate 260ms var(--ui-motion-enter), background-color 150ms,
      border-color 150ms, box-shadow 150ms, row-gap 180ms;
    @starting-style { opacity: .35; translate: 0 8px; }
  }
  html[data-motion="full"] .emitter-list-card:not(.selected) { row-gap: 0; }
  html[data-motion="full"] .emitter-tools:is(.emitter-tools-enter-active, .emitter-tools-leave-active) {
    transition: grid-template-rows 210ms var(--ui-motion-fold-ease), opacity 160ms;
    overflow: clip;
  }
  html[data-motion="full"] :is(.emitter-tools-enter-active, .emitter-tools-leave-active) .row-actions {
    min-height: 0;
    align-self: start;
    overflow: clip;
  }
  html[data-motion="full"] .emitter-tools:is(.emitter-tools-enter-from, .emitter-tools-leave-to) {
    grid-template-rows: 0fr;
    opacity: 0;
  }
  html[data-motion="full"] .variable-automation::details-content {
    interpolate-size: allow-keywords;
    overflow: clip;
    block-size: 0;
    opacity: 0;
    transition: block-size 220ms var(--ui-motion-fold-ease), opacity 160ms, content-visibility 220ms allow-discrete;
  }
  html[data-motion="full"] .variable-automation[open]::details-content { block-size: auto; opacity: 1; }
}

@media (max-width: 560px) {
  .generator-page { padding: 6px; gap: 6px; }
  .generator-page > .generator-topbar {
    grid-template-columns: minmax(0, 1fr) max-content;
    gap: 6px;
    padding: 6px;
  }
  .generator-page-modes { grid-column: 1 / -1; grid-row: 2; }
  .generator-topbar .generator-actions { grid-column: 2; grid-row: 1; width: auto; gap: 4px; }
  .generator-brand h1 { font-size: 14px; }
}
</style>
