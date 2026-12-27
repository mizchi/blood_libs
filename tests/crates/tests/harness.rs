//! 計測と照合の結果の扱いを、決まった時間と出力で確かめる。
//!     cargo test --locked --features harness --test harness
#[path = "../src/bin/bench/harness.rs"]
mod harness;

use harness::{measured, mismatch, shrink, timed, Clock, Found, Outcome, Output, MOST_PASSES};
use roracle::{BenchConfig, Observation, OracleGroup, Status};
use serde_json::Value;
use std::cell::Cell;
use std::rc::Rc;

#[test]
fn the_last_pass_is_returned() {
    for (passes, expected) in [(0, 2), (1, 3), (2, 4), (3, 5), (4, 6), (5, 7)] {
        let calls = Cell::new(0);
        let mut clock = Clock { passes, ns: u64::MAX };
        let last = clock.time(&(), |_| {
            std::thread::sleep(std::time::Duration::from_micros(10));
            calls.set(calls.get() + 1);
            calls.get()
        });
        assert_eq!(last, expected, "{passes} passes");
        assert_eq!(clock.ns == 0, passes == 0, "{passes} passes took {} ns", clock.ns);
    }
}

const SAMPLES: u32 = 4;

/// `rust` と `blood` は、呼び出しの番号と周回数を受け取る。
fn bench(sample: u64, rust: impl Fn(u32, u64) -> Outcome, blood: impl Fn(u32, u64) -> Outcome) -> Value {
    let now = Cell::new(0);
    let passes = [Cell::new(0), Cell::new(0)];
    let counted = |run: &dyn Fn(u32, u64) -> Outcome, calls: &Cell<u32>, passes| {
        calls.set(calls.get() + 1);
        run(calls.get(), passes)
    };
    let calls = [Cell::new(0), Cell::new(0)];
    let mut group = OracleGroup::new("fixed");
    group
        .case("input", ())
        .reference("original", |_| Observation::value(Rc::new(b"same".to_vec())))
        .test_function("rust", timed(&now, &passes[0], sample, |n| counted(&rust, &calls[0], n)))
        .test_function("blood", timed(&now, &passes[1], sample, |n| counted(&blood, &calls[1], n)));
    let config = BenchConfig { baseline: "rust".into(), samples: SAMPLES, warmup: 1, ..Default::default() };
    let report = group.bench_with_clock(config, || now.get()).unwrap();
    measured(&report, &[passes[0].get(), passes[1].get()])
}

fn takes(total: impl Fn(u64) -> u64) -> impl Fn(u32, u64) -> Outcome { move |_, passes| Ok((b"same".to_vec(), total(passes))) }

#[test]
fn averages_keep_their_fraction() {
    // 2 周で 1 ns と 5 ns。1 周の計測では 0 ns になる。
    let row = bench(2, takes(|n| n / 2), takes(|n| n * 5 / 2));
    let median = |side: &str| row[side]["statistics"]["median_ns"].as_f64().unwrap();
    assert_eq!(row["status"], "matched", "{row}");
    assert_eq!((median("rust"), row["rust"]["passes"].as_u64()), (0.5, Some(4)));
    assert_eq!((median("blood"), row["blood"]["passes"].as_u64()), (2.0, Some(1)));
    assert_eq!(row["blood"]["speedup"], 0.25);
    let row = bench(5, |_, n| Ok((b"same".to_vec(), if n == 1 { 2 } else { n * 5 / 2 })), takes(|n| n * 100));
    assert_eq!((&row["rust"]["passes"], &row["rust"]["samples_ns"][0], &row["rust"]["statistics"]["median_ns"]), (&2.into(), &5.into(), &2.5.into()));
}

#[test]
fn an_ordinary_measurement_is_divided_once() {
    let row = bench(2_000_000, takes(|n| n * 1000), takes(|n| n * 250));
    assert_eq!((&row["rust"]["passes"], &row["blood"]["passes"]), (&2000.into(), &8000.into()));
    assert_eq!(row["blood"]["samples_ns"].as_array().unwrap().len(), SAMPLES as usize);
    assert_eq!(row["blood"]["speedup"], 4.0);
}

fn failed<'a>(row: &'a Value, status: &str, phase: &str, implementation: &str) -> &'a str {
    assert_eq!((&row["status"], &row["phase"], &row["implementation"]), (&status.into(), &phase.into(), &implementation.into()), "{row}");
    assert!(row.get("speedup").is_none() && row.get("rust").is_none() && row.get("blood").is_none());
    row["actual"].as_str().unwrap()
}

#[test]
fn a_clock_without_a_valid_time_is_not_a_result() {
    let largest = Cell::new(0);
    let row = bench(1000, takes(|n| n), |_, n| {
        largest.set(largest.get().max(n));
        Ok((b"same".to_vec(), 0))
    });
    assert!(failed(&row, "unknown", "preflight", "blood").contains("did not advance"));
    assert_eq!(largest.get(), MOST_PASSES);
    // 周回数を決めたあとで 0 ns になる場合と、合計があふれる場合。
    let row = bench(1000, |call, n| Ok((b"same".to_vec(), if call > 2 { 0 } else { n })), takes(|n| n));
    failed(&row, "unknown", "clock", "rust");
    let row = bench(1000, takes(|n| n), |call, n| Ok((b"same".to_vec(), if call > 2 { u64::MAX } else { n })));
    assert!(failed(&row, "unknown", "sample", "blood").contains("overflows"));
}

#[test]
fn the_failed_sample_is_shown() {
    let changes = |call, n| Ok((if call > 3 { b"sane".to_vec() } else { b"same".to_vec() }, n));
    for (row, side) in [(bench(1000, changes, takes(|n| n)), "rust"), (bench(1000, takes(|n| n), changes), "blood")] {
        assert_eq!(failed(&row, "mismatch", "sample", side), "sane");
        assert_eq!((&row["expected"], &row["same"], &row["sample"]), (&"same".into(), &2.into(), &1.into()));
    }
    let warmup = |call, n| Ok((if call > 1 { b"sane".to_vec() } else { b"same".to_vec() }, n));
    assert_eq!(failed(&bench(1000, warmup, takes(|n| n)), "mismatch", "warmup", "rust"), "sane");
    let trap = |_, _| Err("blood: trap".to_string());
    assert_eq!(failed(&bench(1000, takes(|n| n), trap), "error", "preflight", "blood"), "blood: trap");
}

/// 10 以上の数を 0 と数える誤りと、`broken` で決まる別の失敗を持つ移植と比べる。
fn compare(input: Vec<u64>, broken: impl Fn(&[u64]) -> Option<String>) -> Option<Found<Vec<u64>>> {
    let text = |x: u64| -> Output { Rc::new(x.to_string().into_bytes()) };
    let mut group = OracleGroup::new("sum");
    group
        .case("0", input)
        .reference("original", |xs: &Vec<u64>| Observation::value(text(xs.iter().sum())))
        .test_function("blood", |xs| match broken(xs) {
            Some(message) => Observation::Error { message },
            None => Observation::value(text(xs.iter().filter(|x| **x < 10).sum())),
        });
    Found::first(&group.check().unwrap())
}

fn without_one(xs: &Vec<u64>) -> Vec<Vec<u64>> {
    (0..xs.len()).map(|at| [&xs[..at], &xs[at + 1..]].concat()).collect()
}

#[test]
fn a_smaller_input_with_another_failure_is_not_taken() {
    // 3 個より短いと、別の原因で失敗する。
    let short = |xs: &[u64]| (xs.len() < 3).then(|| "trap: too short".to_string());
    let first = compare(vec![1, 20, 2, 3, 4], short).unwrap();
    let (found, reproduced) = shrink(first, without_one, |xs| compare(xs, short));
    assert_eq!((found.status, found.input.len(), reproduced), (Status::Mismatch, 3, true));
    assert!(found.input.contains(&20));
    assert_eq!(mismatch(&found, reproduced)["status"], "mismatch");
}

#[test]
fn errors_shrink_only_with_the_same_words() {
    let traps = |xs: &[u64]| match xs.len() {
        0 | 1 => Some("empty table".to_string()),
        n => Some(format!("index {n} out of range")),
    };
    let first = compare(vec![1, 2, 3, 4], traps).unwrap();
    let (found, reproduced) = shrink(first, without_one, |xs| compare(xs, traps));
    assert_eq!((found.input.len(), reproduced), (2, true));
    assert_eq!(mismatch(&found, reproduced)["actual"], "index 2 out of range");
}

#[test]
fn the_last_failure_is_kept_when_it_does_not_come_back() {
    let none = |_: &[u64]| None;
    let first = compare(vec![1, 20], none).unwrap();
    let calls = Cell::new(0);
    let (found, reproduced) = shrink(first, without_one, |xs| {
        calls.set(calls.get() + 1);
        if calls.get() > 1 { None } else { compare(xs, none) }
    });
    assert_eq!((found.input, reproduced), (vec![20], false));
}
