package cn.coostack.toolsverification

import cn.coostack.cooparticlesapi.cparticle.path.CParticlePathCpuEvaluator
import cn.coostack.cooparticlesapi.cparticle.path.CParticlePathDefinition
import cn.coostack.cooparticlesapi.cparticle.path.CParticlePathPoint
import cn.coostack.cooparticlesapi.cparticle.path.CParticlePathSegmentType
import cn.coostack.cooparticlesapi.cparticle.path.CParticlePathProgressMode
import cn.coostack.cooparticlesapi.cparticle.path.CParticlePathPlayMode
import cn.coostack.cooparticlesapi.cparticle.path.CParticlePathOffsetMode
import cn.coostack.cooparticlesapi.cparticle.path.CParticlePathForwardAxis
import cn.coostack.cooparticlesapi.cparticle.path.CParticlePathBirth
import cn.coostack.cooparticlesapi.cparticle.path.CParticlePathEvaluator
import cn.coostack.cooparticlesapi.cparticle.path.CParticlePathOrientation
import cn.coostack.cooparticlesapi.cparticle.path.CooPathLayer
import cn.coostack.cooparticlesapi.gpudata.CooGpuDataLayer
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import net.minecraft.world.phys.Vec3
import org.joml.Matrix4f
import org.joml.Quaternionf
import java.io.File
import kotlin.math.abs

/** 不启动游戏或 GL，上载纯内存图层，对照网页结果与本地权威 evaluator。 */
fun main(args: Array<String>) {
    val cases = JsonParser.parseString(File(args[0]).readText()).asJsonArray
    var count = 0
    var maxError = 0.0
    for (entry in cases) {
        val fixture = entry.asJsonObject
        val path = fixture.getAsJsonObject("path")
        val definition = CParticlePathDefinition(
            path.getAsJsonArray("points").map {
                val point = it.asJsonObject
                CParticlePathPoint(point.vector("position"), point.vector("inHandle"), point.vector("outHandle"))
            },
            CParticlePathSegmentType.valueOf(path["segmentType"].asString),
            path["closed"].asBoolean,
        )
        val layer = CooGpuDataLayer(CooPathLayer.layout, CooPathLayer.layerFloats(1))
        layer.data[CooPathLayer.SLOT_TABLE] = CooPathLayer.PAYLOAD_BASE.toFloat()
        definition.writeToLayer(layer, CooPathLayer.PAYLOAD_BASE, 1)
        val binding = path["binding"].takeUnless { it.isJsonNull }?.asJsonObject
        val matrix = binding?.let {
            val rotation = it.vector("rotation")
            val scale = it.vector("scale")
            Matrix4f().rotationXYZ(
                (rotation.x * Math.PI / 180.0).toFloat(),
                (rotation.y * Math.PI / 180.0).toFloat(),
                (rotation.z * Math.PI / 180.0).toFloat(),
            ).scale(scale.x.toFloat(), scale.y.toFloat(), scale.z.toFloat())
        }
        val birth = fixture.getAsJsonObject("birth")
        val input = CParticlePathCpuEvaluator.Input(
            progressMode = CParticlePathProgressMode.valueOf(path["progressMode"].asString),
            playMode = CParticlePathPlayMode.valueOf(path["playMode"].asString),
            offsetRadius = path["offsetRadius"].asDouble,
            phaseRadians = path["phaseRadians"].asDouble,
            angularVelocityRadiansPerTick = path["angularVelocityRadiansPerTick"].asDouble,
            playPeriodTicks = path["playPeriodTicks"].asDouble,
            offsetMode = CParticlePathOffsetMode.valueOf(path["offsetMode"].asString),
            forwardAxis = CParticlePathForwardAxis.valueOf(path["forwardAxis"].asString),
            customForwardAxis = path.vector("customForwardAxis"),
            bindingQuaternion = matrix?.let { CParticlePathEvaluator.quaternionOf(it) } ?: Quaternionf(),
            bindingScale = matrix?.let {
                Vec3(
                    Vec3(it.m00().toDouble(), it.m10().toDouble(), it.m20().toDouble()).length(),
                    Vec3(it.m01().toDouble(), it.m11().toDouble(), it.m21().toDouble()).length(),
                    Vec3(it.m02().toDouble(), it.m12().toDouble(), it.m22().toDouble()).length(),
                )
            } ?: Vec3(1.0, 1.0, 1.0),
            birth = CParticlePathBirth(birth.vector("position"), birth["age"].asDouble),
        )
        for (sample in fixture.getAsJsonArray("samples")) {
            val s = sample.asJsonObject
            val age = s["age"].asDouble
            val result = checkNotNull(CParticlePathCpuEvaluator.evaluate(layer.data, 0, age - 1.0, 100.0, input))
            val expected = s.getAsJsonObject("expected")
            val error = result.position.distanceTo(expected.vector("position"))
            maxError = maxOf(error, maxError)
            check(error < 0.0001) { "${fixture["name"]} age=$age position error=$error actual=${result.position} expected=${expected["position"]}" }
            check(result.direction.distanceTo(expected.vector("direction")) < 0.0001) { "${fixture["name"]} age=$age direction" }
            check(result.wrapped == expected["wrapped"].asBoolean) { "${fixture["name"]} age=$age wrapped" }
            val rotation = CParticlePathOrientation.angles(result.direction, input.forwardAxis, input.customForwardAxis)
            val expectedRotation = expected["rotation"]
            check((rotation == null) == expectedRotation.isJsonNull) { "${fixture["name"]} age=$age rotation null" }
            if (rotation != null) {
                val r = expectedRotation.asJsonObject
                val actual = Quaternionf().rotationXYZ(rotation.x, rotation.y, rotation.z)
                val target = Quaternionf().rotationXYZ(
                    (r["pitch"].asDouble * Math.PI / 180.0).toFloat(),
                    (r["yaw"].asDouble * Math.PI / 180.0).toFloat(),
                    (r["roll"].asDouble * Math.PI / 180.0).toFloat(),
                )
                check(abs(actual.dot(target)) > 0.9999) { "${fixture["name"]} age=$age rotation" }
            }
            count++
        }
    }
    val dynamicDefinition = CParticlePathDefinition(
        listOf(CParticlePathPoint(Vec3.ZERO), CParticlePathPoint(Vec3(4.0, 0.0, 0.0))),
    )
    val dynamicLayer = CooGpuDataLayer(CooPathLayer.layout, CooPathLayer.layerFloats(1))
    dynamicLayer.data[CooPathLayer.SLOT_TABLE] = CooPathLayer.PAYLOAD_BASE.toFloat()
    repeat(20) { frame ->
        val previousRevision = dynamicDefinition.revision
        dynamicDefinition.setPoints(
            listOf(
                CParticlePathPoint(Vec3(0.0, frame.toDouble(), 0.0)),
                CParticlePathPoint(Vec3(4.0, frame.toDouble(), 0.0)),
            ),
        )
        check(dynamicDefinition.revision > previousRevision)
        dynamicDefinition.writeToLayer(dynamicLayer, CooPathLayer.PAYLOAD_BASE, 1)
        val result = checkNotNull(
            CParticlePathCpuEvaluator.evaluate(
                dynamicLayer.data, 0, frame.toDouble(), 100.0, CParticlePathCpuEvaluator.Input(),
            ),
        )
        check(abs(result.position.y - frame.toDouble()) < 0.0001)
    }
    println("PASS: $count actual API path evaluations and 20 setPoints updates, max position error=$maxError; no Minecraft/GL launch")
}

private fun JsonObject.vector(key: String): Vec3 {
    val v = getAsJsonObject(key)
    return Vec3(v["x"].asDouble, v["y"].asDouble, v["z"].asDouble)
}
