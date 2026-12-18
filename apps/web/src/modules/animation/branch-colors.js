export const branchColors=[
  ['海蓝','#62a5ec'],['翡翠','#57b99a'],['琥珀','#e4ac52'],['玫红','#d87896'],['紫罗兰','#a788eb'],
  ['浅青','#54c4d0'],['珊瑚','#eb886c'],['草绿','#98be62'],['靛蓝','#848be2'],['银灰','#acb6c5']
];
export const colorOf=(branch,index)=>branchColors.find(([,hex])=>hex===branch?.color)?.[1]??branchColors[Math.max(0,index)%10][1];
