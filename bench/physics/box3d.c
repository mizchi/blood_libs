// bench/physics.blood の pyramid3 と pile3 を Box3D で動かす。使い方: box3d <pyramid|pile> <N> <STEPS> <THREADS> [rest]
// rest を付けると、止まった物体を休ませる (スリープ)。
#include "box3d/box3d.h"
#include "box3d/collision.h"
#include "clock.h"
#include <math.h>
#include <string.h>

static void fixed(b3WorldId w, float x, float y, float z, float hx, float hy, float hz)
{
	b3BodyDef d = b3DefaultBodyDef();
	d.position = (b3Pos){x, y, z};
	b3ShapeDef s = b3DefaultShapeDef();
	b3BoxHull box = b3MakeBoxHull(hx, hy, hz);
	b3CreateHullShape(b3CreateBody(w, &d), &s, &box.base);
}

// 軸 (0.6, 0, 0.8) のまわりに 2 * half だけ回した位置に置く。
static b3BodyId body(b3WorldId w, float x, float y, float z, float half)
{
	b3BodyDef d = b3DefaultBodyDef();
	d.type = b3_dynamicBody;
	d.position = (b3Pos){x, y, z};
	d.rotation = (b3Quat){{sinf(half) * 0.6f, 0, sinf(half) * 0.8f}, cosf(half)};
	return b3CreateBody(w, &d);
}

static b3WorldId world(bool rests, int threads)
{
	b3WorldDef d = b3DefaultWorldDef();
	d.gravity = (b3Vec3){0, -10, 0};
	d.enableSleep = rests;
	d.workerCount = threads;
	return b3CreateWorld(&d);
}

// 場面を作り、最後に置いた物体を返す。
static b3BodyId scene(b3WorldId w, bool pyramid, int n)
{
	b3ShapeDef s = b3DefaultShapeDef();
	b3BodyId last = b3_nullBodyId;
	if (pyramid)
	{
		b3BoxHull box = b3MakeBoxHull(0.5f, 0.5f, 0.5f);
		fixed(w, 0, -1, 0, 100, 1, 100);
		for (int i = 0; i < n; i++)
			for (int j = i; j < n; j++)
			{
				last = body(w, (i + 1) * 0.5f + (j - i) - n * 0.5f, i + 0.5f, 0, 0);
				b3CreateHullShape(last, &s, &box.base);
			}
	}
	else
	{
		b3BoxHull box = b3MakeBoxHull(0.5f, 0.35f, 0.25f);
		b3Sphere ball = {{0, 0, 0}, 0.4f};
		fixed(w, 0, -1, 0, 8, 1, 8);
		fixed(w, -7, 50, 0, 1, 50, 8);
		fixed(w, 7, 50, 0, 1, 50, 8);
		fixed(w, 0, 50, -7, 8, 50, 1);
		fixed(w, 0, 50, 7, 8, 50, 1);
		for (int i = 0; i < n; i++)
		{
			last = body(w, (i % 9) * 1.25f - 5, (i / 81) * 1.25f + 1, (i / 9 % 9) * 1.25f - 5, i * 0.5f);
			if (i % 4 == 0) b3CreateSphereShape(last, &s, &ball);
			else b3CreateHullShape(last, &s, &box.base);
		}
	}
	return last;
}

#ifdef __wasm__
// bench/physics/wasm.mjs が呼ぶ。kind は 0 がピラミッド、which は 0 が最後の物体の高さ、2 が接触の数。
__attribute__((export_name("measure"))) float measure(int kind, int n, int steps, int rests, int which)
{
	b3WorldId w = world(rests, 1);
	b3BodyId last = scene(w, kind == 0, n);
	for (int i = 0; i < steps; i++) b3World_Step(w, 1.0f / 60, 4);
	float y = b3Body_GetPosition(last).y;
	int contacts = b3World_GetCounters(w).contactCount;
	b3DestroyWorld(w);
	return which == 0 ? y : which == 2 ? contacts : 0;
}
#else
int main(int argc, char** argv)
{
	if (argc < 5 || argc > 6) return 2;
	int n = atoi(argv[2]), steps = atoi(argv[3]);
	b3WorldId w = world(argc == 6, atoi(argv[4]));
	b3BodyId last = scene(w, strcmp(argv[1], "pyramid") == 0, n);
	double* ns = malloc(steps * sizeof *ns);
	for (int i = 0; i < steps; i++)
	{
		double t = now_ns();
		b3World_Step(w, 1.0f / 60, 4);
		ns[i] = now_ns() - t;
	}
	char name[64];
	snprintf(name, sizeof name, "rigid3.%s%d%s", argv[1], n, argc == 6 ? "+rest" : "");
	report(name, ns, steps, b3Body_GetPosition(last).y);
}
#endif
