#!/bin/sh
# Renders the whole Everest fly-past. BPY is a Python that has bpy 4.5; the rest is plain Python 3 (numpy, scipy, numba, Pillow, OpenEXR).
# sh make_everest.sh            about an hour on two CPU cores; views already in public/views are kept
cd "$(dirname "$0")"; BPY=${BPY:-python3}; T=/tmp/everest; O=../public/views; mkdir -p $T $O
view() { # view parts ppd samples across extra
  [ -f $O/everest_$(printf %02d $1).webp ] && return
  k=0; while [ $k -lt $2 ]; do python3 everest_fan.py $1 $k $2 --across $5 --rings 3000 $6 && $BPY everest_views.py --view $1 --part $k --ppd $3 --samples $4 | grep -E "rendered|Error"; k=$((k+1)); done
  python3 pack_everest.py $1 $2; rm -f $T/*_$1_*; }
for v in 20 19 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 30 29 28 27 26 25 24 23 22 21; do view $v 2 40 24 1500; done
if [ ! -f $O/everest_end.webp ]; then # everything the aircraft section can look at, from the last point
  k=0; while [ $k -lt 5 ]; do python3 everest_fan.py 20 $k 5 --round --across 1300 --rings 4400 && $BPY everest_views.py --view 20 --part $k --ppd 40 --samples 24 | grep -E "rendered|Error"; k=$((k+1)); done
  python3 pack_everest.py 20 5 --name end; rm -f $T/*_20_*; fi
echo ALLDONE
