//! 計測と照合の結果を roracle に渡し、JSON にするまで。移植のライブラリに依存しないので、単独で試せる。
use roracle::{BenchReport, CheckReport, Observation, Status};
use serde_json::{json, Value};
use std::cell::Cell;
use std::hint::black_box;
use std::rc::Rc;
use std::time::Instant;

pub type Output = Rc<Vec<u8>>;
/// 出力と、全部の周の合計の時間。
pub type Outcome = Result<(Vec<u8>, u64), String>;

pub const MOST_PASSES: u64 = 1 << 20;

pub struct Clock {
    pub passes: u64,
    pub ns: u64,
}

impl Clock {
    /// `work` を何周もして時間を測り、最後の周の結果を返す。入力の準備と結果の書き出しは、この外に置く。
    /// 前の周の結果を捨てる時間は含む。0 周なら、測る前に用意した結果と 0 ns を返す。Blood の `time` と同じ形にする。
    pub fn time<'a, P, T>(&mut self, held: &'a P, work: impl Fn(&'a P) -> T) -> T {
        let mut kept = [work(black_box(held)), work(black_box(held))];
        let start = Instant::now();
        for i in 0..self.passes {
            // 書き込む先を隠し、使われない周の計算を消させない。
            kept[black_box(i & 1) as usize] = work(black_box(held));
        }
        self.ns = if self.passes == 0 { 0 } else { start.elapsed().as_nanos() as u64 };
        let [even, odd] = kept;
        if self.passes % 2 == 1 { even } else { odd }
    }
}

/// 最初の呼び出しで、1 回の計測がおよそ `sample` ns になる周回数を決めて `passes` に入れる。
/// そのあとは合計の時間だけ `now` を進める。1 周あたりの時間は、`measured` で最後に求める。
pub fn timed<'a>(now: &'a Cell<u64>, passes: &'a Cell<u64>, sample: u64, run: impl Fn(u64) -> Outcome + 'a) -> impl FnMut(&()) -> Observation<Output> + 'a {
    let unknown = |reason: &str| Observation::Unknown { reason: reason.into() };
    move |_| {
        if passes.get() > 0 {
            return match run(passes.get()) {
                Ok((out, ns)) => match now.get().checked_add(ns) {
                    // 0 ns なら時計が進まず、roracle が測定不能にする。
                    Some(next) => {
                        now.set(next);
                        Observation::value(Rc::new(out))
                    }
                    None => unknown("the total time overflows"),
                },
                Err(message) => Observation::Error { message },
            };
        }
        let (mut tried, mut first) = (1, None);
        loop {
            let (out, ns) = match run(tried) {
                Ok(done) => done,
                Err(message) => return Observation::Error { message },
            };
            if first.get_or_insert_with(|| out.clone()) != &out {
                return Observation::Error { message: "the output changed while choosing the number of passes".into() };
            }
            if ns > 0 {
                let aimed = u128::from(tried) * u128::from(sample) / u128::from(ns);
                passes.set(aimed.clamp(1, MOST_PASSES.into()) as u64);
                return Observation::value(Rc::new(out));
            }
            if tried == MOST_PASSES { return unknown("the clock did not advance") }
            tried = (tried * 32).min(MOST_PASSES);
        }
    }
}

fn shown(o: &Observation<Output>) -> String {
    match o {
        Observation::Value { value } => String::from_utf8_lossy(value).into_owned(),
        Observation::Error { message } => message.clone(),
        Observation::Unknown { reason } | Observation::Invalid { reason } => reason.clone(),
        Observation::Allowed { .. } => String::new(),
    }
}

struct Failure<'a> {
    phase: &'a str,
    implementation: &'a str,
    sample: Option<u32>,
    iteration: Option<u32>,
    status: Status,
    reference: &'a Observation<Output>,
    actual: &'a Observation<Output>,
}

fn checked<I>(report: &CheckReport<I, Output>) -> Option<Failure<'_>> {
    report.cases.iter().flat_map(|case| case.comparisons.iter().map(move |one| (case, one))).find(|(_, one)| one.status != Status::Matched).map(
        |(case, one)| Failure { phase: "preflight", implementation: &one.id, sample: None, iteration: None, status: one.status, reference: &case.reference, actual: &one.actual },
    )
}

fn failure(report: &BenchReport<(), Output>) -> Option<Failure<'_>> {
    let Some(found) = &report.failure else { return checked(&report.preflight) };
    let case = report.preflight.cases.iter().find(|case| case.case.id == found.case)?;
    Some(Failure {
        phase: &found.phase, implementation: &found.implementation, sample: found.sample, iteration: Some(found.iteration),
        status: found.status, reference: &case.reference, actual: &found.actual,
    })
}

/// 計測の結果。`passes` は実装の並びと同じ順の周回数。失敗したら、時間と比は出さず、失敗した実際の出力を見せる。
pub fn measured(report: &BenchReport<(), Output>, passes: &[u64]) -> Value {
    if report.status != Status::Matched {
        let Some(f) = failure(report) else { return json!({"status": report.status}) };
        let (want, got) = (shown(f.reference), shown(f.actual));
        // 値が違うときだけ、最初に食い違った文字の少し手前から見せる。
        let same = if f.status == Status::Mismatch { want.chars().zip(got.chars()).take_while(|(a, b)| a == b).count() } else { 0 };
        let near = |s: &str| s.chars().skip(same.saturating_sub(40)).take(120).collect::<String>();
        return json!({
            "status": report.status, "phase": f.phase, "implementation": f.implementation, "sample": f.sample, "iteration": f.iteration,
            "same": same, "expected": near(&want), "actual": near(&got),
        });
    }
    let sides: Vec<_> = report.cases[0].measurements.iter().zip(passes).map(|(one, &passes)| {
        let all = one.statistics.as_ref().expect("a matched run has samples");
        let each = |ns: f64| ns / passes as f64;
        let median = each(all.median_ns);
        let statistics = json!({"mean_ns": each(all.mean_ns), "median_ns": median, "min_ns": each(all.min_ns), "max_ns": each(all.max_ns)});
        (one, median, json!({"id": one.id, "passes": passes, "samples_ns": one.samples_ns, "statistics": statistics}))
    }).collect();
    let base = sides.iter().find(|(one, ..)| one.id == report.config.baseline).expect("a registered baseline").1;
    let mut row = json!({"status": report.status});
    for (one, median, mut side) in sides {
        side["speedup"] = json!(base / median);
        row[&one.id] = side;
    }
    row
}

/// 食い違った入力と、そのときの観測。
#[derive(Clone, Debug)]
pub struct Found<I> {
    pub input: I,
    pub implementation: String,
    pub status: Status,
    pub reference: Observation<Output>,
    pub actual: Observation<Output>,
}

impl<I: Clone> Found<I> {
    pub fn first(report: &CheckReport<I, Output>) -> Option<Self> {
        report.cases.iter().find_map(|case| {
            let one = case.comparisons.iter().find(|one| one.status != Status::Matched)?;
            Some(Self { input: case.case.input.clone(), implementation: one.id.clone(), status: one.status, reference: case.reference.clone(), actual: one.actual.clone() })
        })
    }

    /// 縮める間に変わってはいけないもの。添字や長さは入力とともに変わるので、エラーの文言は数字を除いて比べる。
    fn cause(&self) -> (&str, Status, Option<String>) {
        let words = match &self.actual {
            Observation::Error { message: m } | Observation::Unknown { reason: m } | Observation::Invalid { reason: m } => {
                Some(m.split(|c: char| c.is_ascii_digit()).filter(|part| !part.is_empty()).collect::<Vec<_>>().join("#"))
            }
            _ => None,
        };
        (&self.implementation, self.status, words)
    }
}

/// 同じ実装が同じ原因で失敗する入力だけを採って縮める。`compare` は、比べられない入力と一致した入力に None を返す。
/// 最後にもう一度比べ、同じ失敗が出たかどうかも返す。出なければ、最後に見た失敗をそのまま返す。
pub fn shrink<I: Clone>(first: Found<I>, smaller: impl Fn(&I) -> Vec<I>, mut compare: impl FnMut(I) -> Option<Found<I>>) -> (Found<I>, bool) {
    let mut found = first.clone();
    let mut again = |input: I| compare(input).filter(|next| matches!(next.reference, Observation::Value { .. }) && next.cause() == first.cause());
    // 小さい順に並んでいないので、いちばん多く抜いたものから 1 つだけ採り、また縮める。
    while let Some(next) = smaller(&found.input).into_iter().find_map(&mut again) { found = next }
    match again(found.input.clone()) {
        Some(same) => (same, true),
        None => (found, false),
    }
}

/// 照合の結果を見せる形にする。
pub fn mismatch<I: Clone>(found: &Found<I>, reproduced: bool) -> Value {
    let words = |o: &Observation<Output>| shown(o).split_terminator('\n').collect::<Vec<_>>().join(" ");
    json!({
        "status": found.status, "implementation": found.implementation, "reproduced": reproduced,
        "expected": words(&found.reference), "actual": words(&found.actual),
    })
}
