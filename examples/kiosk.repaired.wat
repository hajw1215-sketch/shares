;; A fixed proposal for the browser exercise, equivalent to the repair test.
(module
  (func (export "quote") (param $qty i32) (param $unit i32) (param $discount i32) (result i32)
    (local $gross i32)
    (local.set $gross (i32.mul (local.get $qty) (local.get $unit)))
    (select (i32.const 0)
            (i32.sub (local.get $gross) (local.get $discount))
            (i32.lt_s (local.get $gross) (local.get $discount)))))
