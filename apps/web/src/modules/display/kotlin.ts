import { actionDuration, evaluateScene, normalizeDisplayProject } from './scene.ts';
import type { DisplayProject, EvaluatedNode, Vec3 } from './scene.ts';
import { kotlinMapping } from '../minecraft/kotlin-mapping.ts';

const origin = { x: 0, y: 0, z: 0 };
const utf8 = new TextEncoder();

function base64(json: string) {
  const bytes = utf8.encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

function relativeMatrix(matrix: number[], position: Vec3) {
  const values = matrix.slice();
  values[12] -= position.x;
  values[13] -= position.y;
  values[14] -= position.z;
  if (values.length !== 16 || values.some(v => !Number.isFinite(Math.fround(v)))) throw new Error('展示矩阵超出可渲染范围');
  return values.map(v => Number(v.toPrecision(8)));
}

function frame(nodes: EvaluatedNode[], position: Vec3) {
  return nodes.map(node => {
    const { id, kind, visible, resource, state, pivot } = node;
    const drawable = kind === 'block' || kind === 'item';
    if (drawable && !/^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(resource)) {
      throw new Error(`${node.name} 的资源标识无效：${resource}`);
    }
    if (drawable && resource.startsWith('cpd_external:') && (kind !== 'item' || !node.externalItem)) {
      throw new Error(`${node.name} 的外部物品引用无效，请在资源面板重新选择：${resource}`);
    }
    const world = relativeMatrix(node.worldMatrix, position);
    const model = drawable && node.modelMatrix.some((v, i) => v !== node.worldMatrix[i])
      ? relativeMatrix(node.modelMatrix, position) : null;
    const billboard = node.facing === 'billboard' ? [node.position.x + pivot.x, node.position.y + pivot.y, node.position.z + pivot.z] : null;
    const context = (node.itemContext ?? 'fixed').toUpperCase()
      .replace(/^(FIRST|THIRD)PERSON_(LEFT|RIGHT)HAND$/, '$1_PERSON_$2_HAND');
    if (kind === 'item' && !/^(NONE|GUI|GROUND|HEAD|FIXED|(FIRST|THIRD)_PERSON_(LEFT|RIGHT)_HAND)$/.test(context)) {
      throw new Error(`${node.name} 物品显示上下文无效：${context}`);
    }
    return [id, node.parentId, world, model, billboard, visible && drawable ? kind : '', resource, state,
      context, node.glint ?? false];
  });
}

/** Animation 传入世界姿态，cplib 已在绘制前平移至展示实体原点。 */
export function encodeDisplayFrame(nodes: EvaluatedNode[], position: Vec3): string {
  const encoded = base64(JSON.stringify(frame(nodes, position)));
  if (encoded.length > 32767) throw new Error('展示帧超过 cplib 字符串同步上限，请拆分展示实例');
  return encoded;
}

function bake(project: DisplayProject) {
  const indices = new Map<string, number>();
  const sample = (tick: number, id?: string) => {
    const encoded = base64(JSON.stringify(frame(evaluateScene(project, tick, id), origin)));
    const existing = indices.get(encoded);
    if (existing !== undefined) return existing;
    const index = indices.size;
    indices.set(encoded, index);
    return index;
  };
  sample(0);
  const clips = project.actions.map(action => {
    const end = Math.ceil(actionDuration(project, action));
    if (!Number.isSafeInteger(action.duration) || !Number.isSafeInteger(end)) throw new Error(`${action.name} 时长必须是有效的整数 tick`);
    const frames = Array.from({ length: end + 1 }, (_, tick) => sample(tick, action.id));
    return [action.id, action.name, action.loop ? action.duration : 0, frames];
  });
  // 按 ASCII 分块，避免超出 JVM 单个字符串常量的字节限制。
  const data = [base64(JSON.stringify(clips)), ...indices.keys()].join(':');
  return data.match(/.{1,60000}/g)!.map(chunk => `            "${chunk}"`).join(',\n');
}

// 这些成员在 1.21.1 两套命名中语义相同，只替换调用位置，不改展示帧数据。
const displayTargets = {
  Mojmap: {
    stack: 'com.mojang.blaze3d.vertex.PoseStack', client: 'net.minecraft.client.Minecraft', camera: 'net.minecraft.client.Camera',
    light: 'net.minecraft.client.renderer.LightTexture', buffer: 'net.minecraft.client.renderer.MultiBufferSource',
    overlay: 'net.minecraft.client.renderer.texture.OverlayTexture', components: 'net.minecraft.core.component.DataComponents',
    registries: 'net.minecraft.core.registries.BuiltInRegistries', resource: 'net.minecraft.resources.ResourceLocation',
    context: 'net.minecraft.world.item.ItemDisplayContext', item: 'net.minecraft.world.item.ItemStack', items: 'net.minecraft.world.item.Items',
    state: 'net.minecraft.world.level.block.state.BlockState', property: 'net.minecraft.world.level.block.state.properties.Property',
    cameraPosition: 'position', push: 'pushPose', pop: 'popPose', mul: 'mulPose',
    renderBlock: 'blockRenderer.renderSingleBlock', renderItem: 'renderStatic', fullBright: 'FULL_BRIGHT', overlayUv: 'NO_OVERLAY',
    lookup: 'getOptional', parseId: 'parse', defaultState: 'defaultBlockState()', stateManager: 'stateDefinition',
    setState: 'setValue', parseProperty: 'getValue'
  },
  Yarn: {
    stack: 'net.minecraft.client.util.math.MatrixStack', client: 'net.minecraft.client.MinecraftClient', camera: 'net.minecraft.client.render.Camera',
    light: 'net.minecraft.client.render.LightmapTextureManager', buffer: 'net.minecraft.client.render.VertexConsumerProvider',
    overlay: 'net.minecraft.client.render.OverlayTexture', components: 'net.minecraft.component.DataComponentTypes',
    registries: 'net.minecraft.registry.Registries', resource: 'net.minecraft.util.Identifier',
    context: 'net.minecraft.client.render.model.json.ModelTransformationMode', item: 'net.minecraft.item.ItemStack', items: 'net.minecraft.item.Items',
    state: 'net.minecraft.block.BlockState', property: 'net.minecraft.state.property.Property',
    cameraPosition: 'pos', push: 'push', pop: 'pop', mul: 'multiplyPositionMatrix',
    renderBlock: 'blockRenderManager.renderBlockAsEntity', renderItem: 'renderItem', fullBright: 'MAX_LIGHT_COORDINATE', overlayUv: 'DEFAULT_UV',
    lookup: 'getOrEmpty', parseId: 'of', defaultState: 'defaultState', stateManager: 'stateManager',
    setState: 'with', parseProperty: 'parse'
  }
} as const;

export function generateDisplayKotlin(input: DisplayProject): string {
  const project = normalizeDisplayProject(input);
  const { label, vec3Type: vec, vec3Import, worldType, worldImport } = kotlinMapping(project.mapping);
  const names = displayTargets[label];
  const typePaths: string[] = [names.stack, names.camera, names.client, names.light, names.buffer, names.overlay,
    names.components, names.registries, names.resource, names.context, names.item, worldImport, names.state, names.property, vec3Import];
  const simple = (path: string) => path.slice(path.lastIndexOf('.') + 1);
  const external = Object.entries(project.externalItems ?? {});
  const lookupItem = `${simple(names.registries)}.ITEM.${names.lookup}(${simple(names.resource)}.${names.parseId}(resource)).orElseThrow()`;
  let itemStack = `val type = ${lookupItem}
            ItemStack(type)`;
  if (external.length) {
    typePaths.push(names.items);
    const branches = external.map(([id, item]) => {
      const label = item.name.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ');
      return `                // TODO：${label}，将纸替换为实际物品，可在此设置模型数据。\n                "${id}" -> ItemStack(Items.PAPER)`;
    });
    itemStack = `when (resource) {
${branches.join('\n')}
                else -> ItemStack(${lookupItem})
            }`;
  }
  const contextType = simple(names.context);
  const light = `${simple(names.light)}.${names.fullBright}`;
  const overlay = `OverlayTexture.${names.overlayUv}`;
  const { projectName, packageName } = project;
  const identifier = (value: string) => {
    if (!/^[\p{L}_][\p{L}\p{Nd}_]*$/u.test(value)) throw new Error(`Kotlin 标识符无效：${value}`);
    return /^(?:_+|as|break|class|continue|do|else|false|for|fun|if|in|interface|is|null|object|package|return|super|this|throw|true|try|typealias|typeof|val|var|when|while)$/.test(value) ? `\`${value}\`` : value;
  };
  const header = packageName ? `package ${packageName.split('.').map(identifier).join('.')}\n\n` : '';
  const name = identifier(projectName);
  return `${header}import cn.coostack.cooparticlesapi.annotations.CodecField
import cn.coostack.cooparticlesapi.annotations.CooAutoRegister
import cn.coostack.cooparticlesapi.display.AutoDisplayEntity
import cn.coostack.cooparticlesapi.extend.plus
import com.google.gson.JsonArray
import com.google.gson.JsonParser
${typePaths.map(path => `import ${path}`).join('\n')}
import org.joml.Matrix4f
import org.joml.Quaternionf
import org.joml.Vector3f
import java.util.Base64
import kotlin.math.PI

/** 从受扫描的包注册。动作按本素材的变量值和每个整数 tick 的场景姿态导出。 */
@CooAutoRegister
class ${name}(pos: ${vec}, world: ${worldType}?) : AutoDisplayEntity(pos, world) {
    @CodecField var velocity: ${vec} = ${vec}.ZERO
    @CodecField var rotationDegrees: ${vec} = ${vec}.ZERO
    @CodecField var displayScale = ${vec}(1.0, 1.0, 1.0)
    @CodecField var actionId = ""
    @CodecField var actionTick = 0
    @CodecField var lifetime = -1
    @CodecField private var age = 0
    @CodecField private var externalFrame = ""

    private var lastFrame = ""
    private var externalParts = emptyList<Part>()

    /** 切换到素材内部动作。空标识恢复初始布局。 */
    fun playAction(id: String, startTick: Int = 0) {
        require(id.isEmpty() || id in clips) { "未找到展示动作：$id" }
        actionId = id
        actionTick = startTick
        externalFrame = ""
        markDirty()
    }

    /** 切换到 Animation 提供的完整局部帧，包含成员覆盖和脱离结果。 */
    fun setFrame(encoded: String) {
        if (externalFrame == encoded) return
        externalFrame = encoded
        markDirty()
    }

    override fun tick() {
        super.tick()
        if (externalFrame.isEmpty()) {
            actionTick++
            pos += velocity
        }
        age++
        if (lifetime >= 0 && age >= lifetime) remove()
    }

    override fun renderCenterOffset(): ${vec} = ${vec}.ZERO

    private fun parts(): List<Part> {
        if (externalFrame.isNotEmpty()) {
            if (lastFrame != externalFrame) {
                externalParts = decodeParts(externalFrame)
                lastFrame = externalFrame
            }
            return externalParts
        }
        val frame = if (actionId.isEmpty()) 0 else clips.getValue(actionId).frame(actionTick)
        return frames[frame].value
    }

    private fun rootMatrix(): Matrix4f {
        val radians = PI / 180.0
        return Matrix4f().rotateXYZ(
            (rotationDegrees.x * radians).toFloat(), (rotationDegrees.y * radians).toFloat(),
            (rotationDegrees.z * radians).toFloat()
        ).scale(displayScale.x.toFloat(), displayScale.y.toFloat(), displayScale.z.toFloat())
    }

    /** 通过节点或排列成员标识获取世界变换。相机朝向仅在给出相机坐标时参与计算。 */
    fun anchorMatrix(id: String, cameraPos: ${vec}? = null): Matrix4f {
        val nodes = parts()
        val root = rootMatrix()
        val corrections = cameraCorrections(nodes, root, cameraPos, pos)
        val node = nodes.first { it.id == id }
        return Matrix4f().translation(pos.x.toFloat(), pos.y.toFloat(), pos.z.toFloat())
            .mul(corrections[id] ?: root).mul(node.world)
    }

    override fun render(view: Matrix4f, proj: Matrix4f, modelMatrixStack: ${simple(names.stack)},
                        buffer: ${simple(names.buffer)}, delta: Float, camera: Camera) {
        val client = ${simple(names.client)}.getInstance()
        val root = rootMatrix()
        val nodes = parts()
        val corrections = cameraCorrections(nodes, root, camera.${names.cameraPosition}, position(delta))
        for (node in nodes) {
            if (node.kind.isEmpty()) continue
            modelMatrixStack.${names.push}()
            try {
                modelMatrixStack.${names.mul}(corrections[node.id] ?: root)
                modelMatrixStack.${names.mul}(node.model)
                if (node.kind == "block") {
                    modelMatrixStack.translate(-0.5, -0.5, -0.5)
                    client.${names.renderBlock}(node.block, modelMatrixStack, buffer,
                        ${light}, ${overlay})
                } else {
                    val context = node.context
                    val left = context == ${contextType}.FIRST_PERSON_LEFT_HAND ||
                        context == ${contextType}.THIRD_PERSON_LEFT_HAND
                    client.itemRenderer.${names.renderItem}(null, node.item, context, left, modelMatrixStack,
                        buffer, world, ${light}, ${overlay}, 0)
                }
            } finally {
                modelMatrixStack.${names.pop}()
            }
        }
    }

    private fun cameraCorrections(nodes: List<Part>, root: Matrix4f, cameraPos: ${vec}?, origin: ${vec}): Map<String, Matrix4f> {
        if (cameraPos == null || nodes.none { it.pivot != null }) return emptyMap()
        val byId = nodes.associateBy { it.id }
        val result = mutableMapOf<String, Matrix4f>()
        val camera = cameraPos.subtract(origin).toVector3f()
        for (node in nodes) {
            val inherited = result[node.parent] ?: root
            if (node.pivot == null) {
                result[node.id] = inherited
                continue
            }
            val basis = Matrix4f(inherited)
            byId[node.parent]?.let { basis.mul(it.world) }
            basis.translate(node.pivot)
            if (basis.determinant() == 0f) continue
            val inverse = Matrix4f(basis).invert()
            val direction = inverse.transformPosition(Vector3f(camera))
            if (direction.lengthSquared() == 0f) continue
            val rotation = Quaternionf().rotationTo(Vector3f(0f, 0f, 1f), direction.normalize())
            result[node.id] = basis.rotate(rotation).mul(inverse).mul(inherited)
        }
        return result
    }

    private class Part(row: JsonArray) {
        val id = row[0].asString
        val parent = row[1].takeUnless { it.isJsonNull }?.asString
        val world = matrix(row[2].asJsonArray)
        val model = if (row[3].isJsonNull) world else matrix(row[3].asJsonArray)
        val pivot = row[4].takeUnless { it.isJsonNull }?.asJsonArray?.let {
            Vector3f(it[0].asFloat, it[1].asFloat, it[2].asFloat)
        }
        val kind = row[5].asString
        private val resource = row[6].asString
        val context by lazy { ${contextType}.valueOf(row[8].asString) }
        val item by lazy {
            ${itemStack}.apply { if (row[9].asBoolean) set(${simple(names.components)}.ENCHANTMENT_GLINT_OVERRIDE, true) }
        }
        val block by lazy {
            val type = ${simple(names.registries)}.BLOCK.${names.lookup}(${simple(names.resource)}.${names.parseId}(resource)).orElseThrow()
            var state = type.${names.defaultState}
            for ((key, value) in row[7].asJsonObject.entrySet()) {
                val property = requireNotNull(type.${names.stateManager}.getProperty(key)) { "$resource 缺少属性 $key" }
                state = applyProperty(state, property, value.asString)
            }
            state
        }

        private fun <T : Comparable<T>> applyProperty(state: BlockState, property: Property<T>, value: String): BlockState =
            state.${names.setState}(property, property.${names.parseProperty}(value).orElseThrow())

        private fun matrix(values: JsonArray) = Matrix4f().set(FloatArray(16) { values[it].asFloat })
    }

    private class Clip(val period: Int, val indices: IntArray) {
        fun frame(tick: Int): Int {
            val end = indices.lastIndex
            val index = if (period > 0 && tick > end) end - period + (tick - end) % period
                else tick.coerceIn(0, end)
            return indices[index]
        }
    }

    private companion object {
        val data = listOf(
${bake(project)}
        ).joinToString("").split(':')

        fun decode(encoded: String): JsonArray =
            JsonParser.parseString(Base64.getDecoder().decode(encoded).decodeToString()).asJsonArray

        fun decodeParts(encoded: String) = decode(encoded).map { Part(it.asJsonArray) }
        val frames = data.drop(1).map { encoded -> lazy { decodeParts(encoded) } }
        val clips = buildMap {
            for (entry in decode(data.first())) {
                val row = entry.asJsonArray
                val indices = row[3].asJsonArray
                val clip = Clip(row[2].asInt, IntArray(indices.size()) { indices[it].asInt })
                put(row[0].asString, clip)
            }
        }
    }
}
`;
}
