// bench/physics.blood の pyramid2 と pile2 を Box2D v3 で動かす。使い方: box2d <pyramid|pile> <N> <STEPS> <THREADS> [rest]
// rest を付けると、止まった物体を休ませる (スリープ)。
#include "box2d/box2d.h"
#include "clock.h"
#include <string.h>

static void fixed(b2WorldId w, float x, float y, float hx, float hy)
{
	b2BodyDef d = b2DefaultBodyDef();
	d.position = (b2Pos){x, y};
	b2ShapeDef s = b2DefaultShapeDef();
	b2Polygon box = b2MakeBox(hx, hy);
	b2CreatePolygonShape(b2CreateBody(w, &d), &s, &box);
}

static b2BodyId body(b2WorldId w, float x, float y, float angle, float hx, float hy)
{
	b2BodyDef d = b2DefaultBodyDef();
	d.type = b2_dynamicBody;
	d.position = (b2Pos){x, y};
	d.rotation = b2MakeRot(angle);
	b2ShapeDef s = b2DefaultShapeDef();
	b2Polygon box = b2MakeBox(hx, hy);
	b2BodyId id = b2CreateBody(w, &d);
	b2CreatePolygonShape(id, &s, &box);
	return id;
}

static b2WorldId world(bool rests, int threads)
{
	b2WorldDef d = b2DefaultWorldDef();
	d.gravity = (b2Vec2){0, -10};
	d.enableSleep = rests;
	d.workerCount = threads;
	return b2CreateWorld(&d);
}

// 場面を作り、最後に置いた物体を返す。
static b2BodyId scene(b2WorldId w, bool pyramid, int n)
{
	b2BodyId last = b2_nullBodyId;
	if (pyramid)
	{
		fixed(w, 0, -1, 100, 1);
		for (int i = 0; i < n; i++)
			for (int j = i; j < n; j++) last = body(w, (i + 1) * 0.5f + (j - i) - n * 0.5f, i + 0.5f, 0, 0.5f, 0.5f);
	}
	else
	{
		fixed(w, 0, -1, 27, 1);
		fixed(w, -26, 200, 1, 200);
		fixed(w, 26, 200, 1, 200);
		for (int i = 0; i < n; i++) last = body(w, (i % 40) * 1.2f - 23.4f, (i / 40) * 1.2f + 1, (float)i, 0.5f, 0.3f);
	}
	return last;
}

#ifdef __wasm__
// bench/physics/wasm.mjs が呼ぶ。kind は 0 がピラミッド、which は 0 が最後の物体の高さ、2 が接触の数。
__attribute__((export_name("measure"))) float measure(int kind, int n, int steps, int rests, int which)
{
	b2WorldId w = world(rests, 1);
	b2BodyId last = scene(w, kind == 0, n);
	for (int i = 0; i < steps; i++) b2World_Step(w, 1.0f / 60, 4);
	float y = b2Body_GetPosition(last).y;
	int contacts = b2World_GetCounters(w).contactCount;
	b2DestroyWorld(w);
	return which == 0 ? y : which == 2 ? contacts : 0;
}
#else
int main(int argc, char** argv)
{
	if (argc < 5 || argc > 6) return 2;
	int n = atoi(argv[2]), steps = atoi(argv[3]);
	b2WorldId w = world(argc == 6, atoi(argv[4]));
	b2BodyId last = scene(w, strcmp(argv[1], "pyramid") == 0, n);
	double* ns = malloc(steps * sizeof *ns);
	for (int i = 0; i < steps; i++)
	{
		double t = now_ns();
		b2World_Step(w, 1.0f / 60, 4);
		ns[i] = now_ns() - t;
	}
	char name[64];
	snprintf(name, sizeof name, "rigid2.%s%d%s", argv[1], n, argc == 6 ? "+rest" : "");
	report(name, ns, steps, b2Body_GetPosition(last).y);
}
#endif
