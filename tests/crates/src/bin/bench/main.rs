//! 本物の crate と pkgs/ の移植に同じ入力を与え、出力が同じことを確かめながら、交互に時間を測る。
//! 照合と計測の順番は roracle に任せる。移植は bench/*.blood の静的ライブラリをつなぐ。bench/crates.py が使う。
mod basic;
mod crypto;
mod data;
mod formats;
mod geometry;
mod harness;
mod indexes;
mod input;
mod media;
mod persistent;
mod strings;
mod structures;
mod structs;
mod web;

pub use harness::Clock;
use harness::{measured, mismatch, shrink, timed, Found, Outcome, Output};
pub use input::*;
use roracle::{BenchConfig, Observation, OracleGroup, Status};
use std::cell::Cell;
use std::ffi::{c_char, CStr};
use std::rc::Rc;

// 移植のライブラリのハッシュ。変わったときに cargo がつなぎ直すように、ここで読む。
const _: Option<&str> = option_env!("PORTS");

#[link(name = "ports", kind = "static")]
extern "C" {
    fn ports_bench(
        op: *const u8, op_len: usize, s: *const u8, s_len: usize, ss: *const u8, ss_len: usize, b: *const u8, b_len: usize,
        xs: *const u64, xs_len: usize, fs: *const f64, fs_len: usize, n: u64, passes: u64,
        out: *mut u8, out_len: usize, done: *mut u64, done_len: usize,
    ) -> bool;
    fn blood_last_trap_msg() -> *const c_char;
}

/// 比べる結果を並べる。書き方は bench.blood の Out とそろえる。
#[derive(Default)]
pub struct Out(Vec<u8>);

impl Out {
    pub fn bytes(&mut self, data: &[u8]) { self.0.extend_from_slice(data) }
    pub fn text(&mut self, s: &str) {
        self.bytes(s.as_bytes());
        self.0.push(b'\n');
    }
    pub fn texts<S: AsRef<str>>(&mut self, all: impl IntoIterator<Item = S>) { all.into_iter().for_each(|s| self.text(s.as_ref())) }
    pub fn num(&mut self, x: u64) { self.text(&x.to_string()) }
    pub fn nums(&mut self, all: impl IntoIterator<Item = u64>) { all.into_iter().for_each(|x| self.num(x)) }
    pub fn float(&mut self, x: f64) { self.num(x.to_bits()) }
    /// 数学ライブラリごとに違う最後の数桁を落とす。
    pub fn near(&mut self, x: f64) { self.num(((x + 0.0) as f32).to_bits().into()) }
}

type Run = fn(&Input, &mut Clock, &mut Out);

pub struct Bench {
    /// "パッケージ.場面"。移植の側はこの名前で処理を選ぶ。
    name: &'static str,
    /// Cargo.toml での crate の名前。
    original: &'static str,
    what: &'static str,
    input: Input,
    run: Run,
}

pub fn bench(name: &'static str, original: &'static str, what: &'static str, input: Input, run: Run) -> Bench {
    Bench { name, original, what, input, run }
}

/// 乱数の入力で、出力の全体を比べる。`make` は、だんだん大きくなる 0 からの大きさを受け取る。
pub struct Check {
    /// "パッケージ.check" の形。計測の場面と同じように、移植の側はこの名前で処理を選ぶ。
    name: &'static str,
    make: fn(&mut Dice, usize) -> Input,
    run: fn(&Input, &mut Out),
}

pub fn check(name: &'static str, make: fn(&mut Dice, usize) -> Input, run: fn(&Input, &mut Out)) -> Check { Check { name, make, run } }

fn original(bench: &Bench, passes: u64) -> Outcome {
    let (mut clock, mut out) = (Clock { passes, ns: 0 }, Out::default());
    (bench.run)(&bench.input, &mut clock, &mut out);
    Ok((out.0, clock.ns))
}

fn port(name: &str, i: &Input, passes: u64) -> Outcome {
    let ss: String = i.ss.iter().flat_map(|s| [s.as_str(), "\0"]).collect();
    let (mut out, mut done) = (vec![0u8; 1 << 24], [0u64; 2]);
    let ok = unsafe {
        ports_bench(
            name.as_ptr(), name.len(), i.s.as_ptr(), i.s.len(), ss.as_ptr(), ss.len(), i.b.as_ptr(), i.b.len(),
            i.xs.as_ptr(), i.xs.len(), i.fs.as_ptr(), i.fs.len(), i.n, passes,
            out.as_mut_ptr(), out.len(), done.as_mut_ptr(), done.len(),
        )
    };
    if !ok {
        let trap = unsafe { blood_last_trap_msg() };
        let why = if trap.is_null() { "failed".into() } else { unsafe { CStr::from_ptr(trap) }.to_string_lossy() };
        return Err(format!("blood: {why}"));
    }
    out.truncate(done[0] as usize);
    Ok((out, done[1]))
}

fn measure(bench: &Bench, samples: u32) -> serde_json::Value {
    let now = Cell::new(0);
    let passes = [Cell::new(0), Cell::new(0)];
    let sample = 2_000_000;
    let mut group = OracleGroup::new(bench.name);
    group
        .case("input", ())
        .reference("original", |_| Observation::value(Rc::new(original(bench, 1).unwrap().0)))
        .test_function("rust", timed(&now, &passes[0], sample, |passes| original(bench, passes)))
        .test_function("blood", timed(&now, &passes[1], sample, |passes| port(bench.name, &bench.input, passes)));
    let config = BenchConfig { baseline: "rust".into(), scope: "one pass over the input".into(), samples, warmup: 1, ..Default::default() };
    let report = group.bench_with_clock(config, || now.get()).unwrap();
    let mut row = measured(&report, &[passes[0].get(), passes[1].get()]);
    row["name"] = bench.name.into();
    if report.status == Status::Matched {
        row["crate"] = bench.original.into();
        row["what"] = bench.what.into();
        row["bytes"] = report.preflight.cases[0].reference_len().into();
        row["speedup"] = row["blood"]["speedup"].clone();
    }
    row
}

/// 入力の並びから、`at` 番目のかたまりを抜いたものを順に作る。食い違いの残る小さい入力を探すのに使う。
fn smaller(i: &Input) -> Vec<Input> {
    fn cut<T: Clone>(all: &[T]) -> Vec<Vec<T>> {
        let mut out = Vec::new();
        let mut size = all.len().div_ceil(2);
        while size > 0 && out.len() < 400 {
            out.extend((0..all.len()).step_by(size).map(|at| [&all[..at], &all[(at + size).min(all.len())..]].concat()));
            size = if size == 1 { 0 } else { size.div_ceil(2) };
        }
        out
    }
    let xs = cut(&i.xs).into_iter().map(|xs| Input { xs, ..i.clone() });
    let fs = cut(&i.fs).into_iter().map(|fs| Input { fs, ..i.clone() });
    let ss = cut(&i.ss).into_iter().map(|ss| Input { ss, ..i.clone() });
    let b = cut(&i.b).into_iter().map(|b| Input { b, ..i.clone() });
    xs.chain(ss).chain(b).chain(fs).collect()
}

/// crate がこの入力で panic しないかどうか。
pub fn survives(run: fn(&Input, &mut Out), i: &Input) -> bool {
    let shown = std::panic::take_hook();
    std::panic::set_hook(Box::new(|_| {}));
    let ok = std::panic::catch_unwind(|| run(i, &mut Out::default())).is_ok();
    std::panic::set_hook(shown);
    ok
}

fn compared(check: &Check, inputs: Vec<Input>) -> roracle::CheckReport<Input, Output> {
    let mut group = OracleGroup::new(check.name);
    inputs.into_iter().enumerate().for_each(|(k, input)| { group.case(k.to_string(), input); });
    group
        .reference("original", |i: &Input| {
            let mut out = Out::default();
            (check.run)(i, &mut out);
            Observation::value(Rc::new(out.0))
        })
        .test_function("blood", |i: &Input| match port(check.name, i, 1) {
            Ok((out, _)) => Observation::value(Rc::new(out)),
            Err(message) => Observation::Error { message },
        });
    group.check().unwrap()
}

/// `count` 個の入力で比べる。食い違ったら、入力を縮めてから見せる。
fn verify(check: &Check, count: usize) -> serde_json::Value {
    let mut dice = Dice::new(99);
    let inputs: Vec<_> = (0..count).map(|k| (check.make)(&mut dice, k.min(LARGEST))).collect();
    let (mut bytes, mut wrong, mut first) = (0, 0, None);
    // 出力をためすぎないよう、100 個ずつ比べる。
    for some in inputs.chunks(100) {
        let report = compared(check, some.to_vec());
        bytes += report.cases.iter().map(|c| match &c.reference { Observation::Value { value } => value.len(), _ => 0 }).sum::<usize>();
        wrong += report.cases.iter().filter(|c| c.comparisons[0].status != Status::Matched).count();
        if first.is_none() { first = Found::first(&report) }
    }
    let Some(first) = first else {
        return serde_json::json!({"name": check.name, "status": Status::Matched, "cases": count, "bytes": bytes});
    };
    let (found, reproduced) = shrink(first, smaller, |i| if survives(check.run, &i) { Found::first(&compared(check, vec![i])) } else { None });
    let i = &found.input;
    let mut row = mismatch(&found, reproduced);
    row["name"] = check.name.into();
    row["cases"] = count.into();
    row["wrong"] = wrong.into();
    row["input"] = format!("xs={:?} ss={:?} b={:?} fs={:?} s={:?} n={}", i.xs, i.ss, i.b, i.fs, i.s, i.n).into();
    row
}

/// 入力の大きさの上限。
const LARGEST: usize = 400;

trait ReferenceLen {
    fn reference_len(&self) -> usize;
}
impl ReferenceLen for roracle::CaseReport<(), Output> {
    fn reference_len(&self) -> usize {
        match &self.reference { Observation::Value { value } => value.len(), _ => 0 }
    }
}

/// 引数は、計測の回数と、測るパッケージの名前か場面の名前。名前がなければ全部を測る。
/// 先頭が check なら、測る代わりに、続く数だけ乱数の入力を作って比べる。
fn main() {
    let mut args = std::env::args().skip(1).peekable();
    let checking = args.next_if_eq("check").is_some();
    let samples = args.next().and_then(|n| n.parse().ok()).expect("samples");
    let only: Vec<String> = args.collect();
    if checking {
        for one in structs::checks().into_iter().chain(indexes::checks()).chain(persistent::checks()).chain(geometry::checks()) {
            let package = one.name.split('.').next().unwrap();
            if only.is_empty() || only.iter().any(|o| o == package || o == one.name) {
                println!("{}", verify(&one, samples as usize));
            }
        }
        return;
    }
    for bench in [basic::all(), crypto::all(), data::all(), formats::all(), strings::all(), structs::all(), indexes::all(), geometry::all(), structures::all(), persistent::all(), media::all(), web::all()].into_iter().flatten() {
        let package = bench.name.split('.').next().unwrap();
        if only.is_empty() || only.iter().any(|o| o == package || o == bench.name) {
            println!("{}", measure(&bench, samples));
        }
    }
}
